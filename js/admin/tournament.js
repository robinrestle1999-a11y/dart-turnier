/* =========================================================================
   Ein Turnier verwalten: Einstellungen, Startplätze, Scheiben & QR,
   Auslosung & Turnierbaum, Spielbetrieb
   ========================================================================= */
import {esc, toast, modal, confirmDialog, fmtDate, appUrl, qrSvg} from '../ui/common.js';
import {errText} from '../db.js';
import {STATUS_LABEL, FORMAT_LABEL, OUT_LABEL} from './labels.js';
import {editPlayer, playerLabel} from './players.js';
import {drawTarget} from '../tv-draw.js';
import {downloadPackage} from '../notfall/package.js';   // fest geladen: Paket geht auch, wenn das Netz schon weg ist
import {generateBracket, drawOrder, initState, defaultFormats, formatLabel} from '../engine/bracket.js';
import {renderBracket, viewFromDb, viewFromEngine, matchLabel, drawBracketLines} from '../ui/bracket-view.js';
import {openSummary} from '../ui/match-summary.js';
import {DEFAULT_RANKS} from '../live-data.js';
import {FLOW_OPTS, normFlow, MIN_SEC, MAX_SEC} from '../ui/screen-flow.js';
import {PALETTES, DEFAULT_PALETTE, themeVars, shrinkImage, themeKeeper, applyTheme, setLogo} from '../ui/theme.js';

const TABS = [
  ['einstellungen', 'Einstellungen'], ['startplaetze', 'Startplätze'], ['scheiben', 'Scheiben & QR'],
  ['baum', 'Auslosung & Baum'], ['spielbetrieb', 'Spielbetrieb'], ['halle', 'Hallen-Bildschirm'], ['notfall', 'Notfall & Export'],
];

export async function renderTournament(main, ctx, tid, tab) {
  const {db} = ctx;
  main.innerHTML = `<div class="card mut">Turnier wird geladen …</div>`;
  const S = {t: null, entries: [], players: [], boards: [], rounds: [], matches: [], preview: null};
  const load = async () => {
    [S.t, S.entries, S.players, S.boards, S.rounds, S.matches] = await Promise.all([
      db.getTournament(tid), db.listEntries(tid), db.listPlayers(), db.listBoards(tid), db.listRounds(tid), db.listMatches(tid)]);
    if (!S.rights) S.rights = await (db.myRights ? db.myRights(tid).catch(() => null) : null);
  };
  // Löschen / Passwort ändern: nur Admins oder wer das Turnier angelegt hat
  const isOwner = () => !S.rights || !!S.rights.owner || !!(ctx.me && ctx.me.admin);
  try { await load(); } catch (e) { main.innerHTML = `<div class="card err">${esc(errText(e))}</div>`; return; }
  // Vereinsfarben + Logo des Turniers auch in der Turnierleitung (beim Verlassen zurück auf Standard)
  const keepTheme = themeKeeper(() => db.getLogo(tid));
  keepTheme(S.t.theme);

  const hasBracket = () => S.matches.length > 0;
  const started = () => S.matches.some(m => ['live', 'done'].includes(m.status) && m.result_source !== 'bye');
  const names = () => Object.fromEntries(S.entries.map(e => [e.id, e.name]));

  const draw = () => {
    const t = S.t;
    main.innerHTML = `
      <div class="row" style="margin-bottom:6px"><a href="#/turniere" class="mut small">← Alle Turniere</a></div>
      <div class="row" style="margin-bottom:14px">
        <h1 style="margin:0">${esc(t.name)}</h1><span class="badge st-${t.status}">${STATUS_LABEL[t.status]}</span>
        <button class="code-chip" id="codechip" title="Turnier-ID kopieren">ID <b>${esc(fmtCode(t.code))}</b></button>
        <div class="spacer"></div>
        <span class="mut small">${fmtDate(t.event_date)} · ${FORMAT_LABEL[t.format]} · ${t.start_score} ${OUT_LABEL[t.out_mode]}</span>
      </div>
      <nav class="subtabs">${TABS.map(([k, l]) => `<a class="${k === tab ? 'on' : ''}" href="#/turnier/${tid}/${k}">${l}</a>`).join('')}</nav>
      <div id="sec"></div>`;
    const chip = main.querySelector('#codechip');
    if (chip) chip.onclick = async () => { try { await navigator.clipboard.writeText(t.code); toast('Turnier-ID kopiert'); } catch { toast('Turnier-ID: ' + t.code); } };
    const sec = main.querySelector('#sec');
    ({einstellungen: secSettings, startplaetze: secEntries, scheiben: secBoards, baum: secBracket, spielbetrieb: secPlay, halle: secScreen, notfall: secNotfall}[tab] || secEntries)(sec);
  };

  // Spielzusammenfassung: Klick auf ein Spiel im Turnierbaum oder in den Ergebnissen
  const onSumClick = e => {
    const el = e.target.closest('[data-match],[data-sum]');
    if (!el || !main.contains(el) || e.target.closest('button,a,input,select')) return;
    const m = el.dataset.sum ? S.matches.find(x => x.id === el.dataset.sum) : S.matches.find(x => x.key === el.dataset.match);
    if (!m || !m.entry_a || !m.entry_b || !['done', 'live'].includes(m.status)) return;
    const nm = Object.fromEntries(S.entries.map(x => [x.id, x.name]));
    openSummary(m, {nameA: nm[m.entry_a] || '?', nameB: nm[m.entry_b] || '?', round: (S.rounds.find(r => r.id === m.round_id) || {}).name || '', loadVisits: () => db.listMatchVisits(m.id)});
  };
  main.addEventListener('click', onSumClick);

  /* ================= Darstellung ================= */
  let design = null;                      // Entwurf {palette, brand, logo}, logoData für die Vorschau
  function designCard(t) {
    const th = t.theme || {};
    design = {palette: PALETTES[th.palette] ? th.palette : DEFAULT_PALETTE, brand: th.brand || null, logo: th.logo || null, logoData: design && design.logo === (th.logo || null) ? design.logoData : undefined};
    return `<div class="card stack" id="design" style="margin-top:16px">
      <h2>Darstellung</h2>
      <p class="small mut">Gilt für Hallen-Bildschirm, Live-Ansicht, Counter und diese Turnierleitung. Änderungen erscheinen dort nach wenigen Sekunden.</p>
      <div class="pal-grid">${Object.entries(PALETTES).map(([k, p]) => `<button type="button" class="pal" data-pal="${k}" style="--pb:${p.bg};--pp:${p.panel};--pbr:${p.brand};--pa:${p.accent};--pi:${p.ink}">
        <span class="sw"><i></i><i></i><i></i></span><span>${esc(p.label)}</span></button>`).join('')}</div>
      <div class="row"><label class="check" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="ownBrand"> Eigene Vereinsfarbe</label>
        <input type="color" id="brandCol" aria-label="Vereinsfarbe"></div>
      <div class="row" style="align-items:flex-start;gap:16px">
        <div class="design-prev" id="dprev"></div>
        <div class="stack" style="flex:1;min-width:220px">
          <b>Logo</b>
          <p class="small mut" style="margin:0">Ersetzt die Dartscheibe oben links. Am besten PNG oder SVG mit transparentem Hintergrund; wird automatisch verkleinert.</p>
          <input type="file" id="logoFile" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden>
          <div class="row"><button type="button" class="btn" id="logoUp">Logo hochladen …</button><button type="button" class="btn ghost" id="logoDel">Logo entfernen</button></div>
        </div>
      </div>
      <div class="row"><button type="button" class="btn primary" id="saveDesign">Darstellung speichern</button><span class="small mut" id="dstate"></span></div>
    </div>`;
  }
  function bindDesign(sec) {
    const box = sec.querySelector('#design'); if (!box) return;
    const own = box.querySelector('#ownBrand'), col = box.querySelector('#brandCol'), prev = box.querySelector('#dprev');
    const paint = () => {
      box.querySelectorAll('[data-pal]').forEach(b => b.classList.toggle('on', b.dataset.pal === design.palette));
      own.checked = !!design.brand; col.disabled = !design.brand; col.value = design.brand || PALETTES[design.palette].brand;
      const {vars} = themeVars({palette: design.palette, brand: design.brand});
      prev.setAttribute('style', Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';'));
      const logo = design.logoData ? `<div class="logo dp-logo" style="background:url('${design.logoData}') center/contain no-repeat;border-radius:4px"></div>` : '<div class="logo dp-logo"></div>';
      prev.innerHTML = `<div class="dp-head">${logo}<b>${esc(S.t.name)}</b><span class="dp-clock">19:42</span></div>
        <div class="dp-card"><div class="dp-row"><span class="dp-bno">3</span><b>Anna</b><span class="dp-rest">141</span></div>
        <div class="dp-row on"><span class="dp-bno">3</span><b>Ben</b><span class="dp-rest">32</span></div></div>
        <div class="dp-chips"><span class="dp-btn">Weiter</span><span class="dp-live"><i class="ldot"></i>LIVE</span><span class="dp-ok">Check 32</span></div>`;
      box.querySelector('#logoDel').disabled = !design.logo;
    };
    box.querySelectorAll('[data-pal]').forEach(b => b.onclick = () => { design.palette = b.dataset.pal; if (design.brand && !own.checked) design.brand = null; paint(); });
    own.onchange = () => { design.brand = own.checked ? col.value : null; paint(); };
    col.oninput = () => { design.brand = col.value; paint(); };
    const save = async (msg = 'Darstellung gespeichert') => {
      const theme = {palette: design.palette, ...(design.brand ? {brand: design.brand} : {}), ...(design.logo ? {logo: design.logo} : {})};
      S.t = await db.saveTournament({id: tid, theme}); keepTheme(S.t.theme); toast(msg);
    };
    box.querySelector('#saveDesign').onclick = async () => { try { await save(); } catch (e) { toast(errText(e)); } };
    const file = box.querySelector('#logoFile');
    box.querySelector('#logoUp').onclick = () => file.click();
    file.onchange = async () => {
      const f = file.files && file.files[0]; file.value = ''; if (!f) return;
      try {
        const data = await shrinkImage(f);
        await db.saveLogo(tid, data);
        design.logoData = data; design.logo = Date.now().toString(36);
        await save('Logo gespeichert'); paint();
      } catch (e) { toast(errText(e)); }
    };
    box.querySelector('#logoDel').onclick = async () => {
      try { await db.deleteLogo(tid); design.logo = null; design.logoData = null; await save('Logo entfernt'); paint(); } catch (e) { toast(errText(e)); }
    };
    paint();
    if (design.logo && design.logoData === undefined) db.getLogo(tid).then(d => { design.logoData = d; paint(); }).catch(() => {});
  }

  /* ================= Einstellungen ================= */
  function secSettings(sec) {
    const t = S.t, locked = hasBracket(), running = ['running', 'finished'].includes(t.status);
    const opt = (v, l, cur) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`;
    sec.innerHTML = `<form class="card stack" id="sf">
      <div class="form2">
        <label class="full">Name<input name="name" value="${esc(t.name)}" required></label>
        <label>Datum<input name="event_date" type="date" value="${t.event_date || ''}"></label>
        <label>Turniermodus<select name="format" ${locked ? 'disabled' : ''}>${opt('double_ko', 'Doppel-K.O.', t.format)}${opt('ko', 'K.O.', t.format)}</select></label>
        <label>Startpunkte<select name="start_score" ${running ? 'disabled' : ''}>${[301, 501, 701].map(v => opt(v, v, t.start_score)).join('')}</select></label>
        <label>Check-out<select name="out_mode" ${running ? 'disabled' : ''}>${opt('double', 'Double-Out', t.out_mode)}${opt('master', 'Master-Out (Double oder Triple)', t.out_mode)}${opt('single', 'Single-Out', t.out_mode)}</select></label>

        <label>Auslosung<select name="seeding" ${locked ? 'disabled' : ''}>${opt('random', 'zufällig', t.seeding)}${opt('manual', 'mit Setzliste', t.seeding)}</select></label>
      </div>
      <div class="stack">
        ${t.format === 'double_ko' ? `<label class="check"><input type="checkbox" name="grand_final_reset" ${t.grand_final_reset ? 'checked' : ''} ${locked ? 'disabled' : ''}>
          Grand Final mit Reset: Gewinnt der Loser-Bracket-Sieger das erste Finale, gibt es ein Entscheidungsspiel</label>` : ''}
        ${t.format === 'ko' ? `<label class="check"><input type="checkbox" name="third_place" ${t.third_place ? 'checked' : ''} ${locked ? 'disabled' : ''}> Spiel um Platz 3</label>` : ''}
        <label class="check"><input type="checkbox" name="ask_double_darts" ${t.ask_double_darts ? 'checked' : ''}> Beim Checkout „Darts aufs Doppel“ abfragen (für die Checkout-Quote, kostet etwas Zeit)</label>
        <p class="small mut">Ob je Aufnahme oder je Dart gezählt wird, wählt der Schreiber am Counter vor jedem Spiel.</p>
        <label class="check"><input type="checkbox" name="is_public" ${t.is_public ? 'checked' : ''}> Für Besucher sichtbar (Live-Ansicht per QR-Code)</label>
      </div>
      ${locked ? `<p class="small mut">Modus, Auslosung und Finale sind gesperrt, weil der Turnierbaum schon erzeugt ist. Zum Ändern den Baum unter „Auslosung & Baum“ verwerfen.</p>` : ''}
      ${running ? `<p class="small mut">Spielregeln sind gesperrt, solange das Turnier läuft.</p>` : ''}
      <div class="row"><button class="btn primary">Speichern</button></div>
    </form>
    ${designCard(t)}
    <form class="card stack" id="pwf" style="margin-top:16px">
      <h2>Zugang für Helfer</h2>
      <p>Turnier-ID: <b class="code-big">${esc(fmtCode(t.code))}</b></p>
      <p class="small mut">Mit Turnier-ID und Passwort öffnen Helfer das Turnier ohne eigenes Konto (Turnierleitung → „Turnier öffnen“).
        Beim Ändern werden alle anderen Geräte sofort ausgesperrt und brauchen das neue Passwort.
        Status: <b id="pwstate">…</b></p>
      ${isOwner() ? `<div class="row"><input name="p" type="text" autocomplete="off" minlength="6" placeholder="neues Passwort (mind. 6 Zeichen)" style="flex:1;min-width:200px">
        <button class="btn">Passwort setzen</button></div>` : `<p class="small mut">Das Passwort ändern können nur Admins oder wer das Turnier angelegt hat.</p>`}
    </form>
    ${isOwner() ? `<div class="card stack danger-zone" style="margin-top:16px">
      <h2>Turnier löschen</h2>
      <p class="small mut">Löscht das Turnier mit allen Startplätzen, Scheiben, Spielen, Aufnahmen und den nur für dieses Turnier angelegten Spielern.
        Spieler aus der gemeinsamen Datenbank bleiben erhalten. Das lässt sich nicht rückgängig machen.</p>
      <div><button type="button" class="btn danger" id="del">Turnier löschen …</button></div>
    </div>` : ''}`;
    const f = sec.querySelector('#sf');
    f.format.onchange = () => { S.t = {...S.t, format: f.format.value}; secSettings(sec); };
    f.onsubmit = async e => {
      e.preventDefault();
      const patch = {id: t.id, name: f.name.value.trim() || t.name, event_date: f.event_date.value || null,
        ask_double_darts: f.ask_double_darts.checked, is_public: f.is_public.checked};
      if (!locked) Object.assign(patch, {format: f.format.value, seeding: f.seeding.value,
        grand_final_reset: f.grand_final_reset ? f.grand_final_reset.checked : t.grand_final_reset,
        third_place: f.third_place ? f.third_place.checked : t.third_place});
      if (!running) Object.assign(patch, {start_score: +f.start_score.value, out_mode: f.out_mode.value});
      try { S.t = await db.saveTournament(patch); toast('Gespeichert'); draw(); } catch (err) { toast(errText(err)); }
    };
    bindDesign(sec);
    db.tournamentHasPassword(t.id).then(has => { const el = sec.querySelector('#pwstate'); if (el) el.textContent = has ? 'vergeben' : 'noch keins – ohne Passwort kann nur ein Admin das Turnier öffnen'; }).catch(() => {});
    const pwf = sec.querySelector('#pwf');
    pwf.onsubmit = async e => {
      e.preventDefault();
      if (!pwf.p) return;
      if (pwf.p.value.length < 6) { toast('Das Passwort braucht mindestens 6 Zeichen.'); return; }
      if (!await confirmDialog('Turnier-Passwort ändern', 'Alle anderen Geräte, die dieses Turnier geöffnet haben, werden ausgesperrt und brauchen das neue Passwort.', 'Ändern')) return;
      try { await db.setTournamentPassword(t.id, pwf.p.value); pwf.p.value = ''; toast('Passwort gespeichert'); secSettings(sec); } catch (err) { toast(errText(err)); }
    };
    const delBtn = sec.querySelector('#del');
    if (delBtn) delBtn.onclick = async () => {
      const r = await modal({
        title: 'Turnier endgültig löschen',
        body: `<p>Zur Bestätigung bitte den Namen des Turniers eintippen:</p><p><b>${esc(t.name)}</b></p><input name="n" autocomplete="off">`,
        buttons: [{label: 'Abbrechen', value: null}, {label: 'Endgültig löschen', value: 'ok', primary: true, danger: true}],
        validate: f => f.n.value.trim() === t.name.trim() ? '' : 'Der Name stimmt nicht überein.',
      });
      if (!r) return;
      try { await db.deleteTournament(t.id); if (ctx.refreshMe) await ctx.refreshMe(); toast('Turnier gelöscht'); location.hash = '#/turniere'; } catch (err) { toast(errText(err)); }
    };
  }

  /* ================= Startplätze ================= */
  function secEntries(sec) {
    const locked = hasBracket(), manual = S.t.seeding === 'manual';
    const pmap = Object.fromEntries(S.players.map(p => [p.id, p]));
    const used = new Set(S.entries.flatMap(e => e.player_ids));
    const active = S.entries.filter(e => !e.withdrawn);
    const checked = active.filter(e => e.checked_in).length;
    sec.innerHTML = `<div class="card stack">
      <div class="row">
        <span><b>${active.length}</b> angemeldet · <b>${checked}</b> eingecheckt</span><div class="spacer"></div>
        ${locked ? '' : `<button class="btn" id="addS">+ Einzelspieler</button><button class="btn" id="addT">+ Team</button>`}
      </div>
      ${S.entries.length ? `<table class="tbl"><thead><tr><th>Startplatz</th><th class="hide-sm">Mitglieder</th>${manual ? '<th>Setzplatz</th>' : ''}<th>Check-in</th><th></th></tr></thead><tbody>
        ${S.entries.map(e => `<tr class="${e.withdrawn ? 'archived' : ''}">
          <td><b>${esc(e.name)}</b> ${e.kind === 'team' ? '<span class="badge">Team</span>' : ''} ${e.withdrawn ? '<span class="badge bad">zurückgezogen</span>' : ''}</td>
          <td class="hide-sm small mut">${e.player_ids.map(id => esc(pmap[id] ? playerLabel(pmap[id]) : '?')).join(', ')}</td>
          ${manual ? `<td><input class="seed-in" type="number" min="1" value="${e.seed || ''}" data-seed="${e.id}" ${locked ? 'disabled' : ''} placeholder="–"></td>` : ''}
          <td><label class="switch"><input type="checkbox" data-ci="${e.id}" ${e.checked_in ? 'checked' : ''} ${locked || e.withdrawn ? 'disabled' : ''}><span></span></label></td>
          <td class="act"><div class="row" style="justify-content:flex-end">
            ${e.kind === 'team' && !locked ? `<button class="btn ghost small" data-team="${e.id}">Bearbeiten</button>`
              : `<button class="btn ghost small" data-ename="${e.id}">${locked ? 'Name ändern' : 'Bearbeiten'}</button>`}
            ${locked ? '' : `<button class="btn ghost small danger" data-del="${e.id}">Entfernen</button>`}
          </div></td></tr>`).join('')}
      </tbody></table>` : `<p class="mut">Noch keine Startplätze. Füge Einzelspieler oder Teams hinzu.</p>`}
      ${S.entries.length && !locked ? `<div class="row"><button class="btn small" id="ciAll">Alle einchecken</button><button class="btn small ghost" id="ciNone">Check-in zurücksetzen</button></div>` : ''}
      <p class="small mut">${locked ? 'Der Turnierbaum ist erzeugt – Startplätze sind gesperrt. Namen lassen sich weiterhin ändern („Name ändern“).' :
        'Ausgelost werden nur eingecheckte Startplätze. Teams und Einzelspieler spielen im selben Baum; die Statistik läuft je Startplatz. Einzelspieler starten unter ihrem Spitznamen, falls einer gepflegt ist – „Bearbeiten“ ändert Spitzname und Namen im Turnier.'}
        ${manual && !locked ? ' Setzplatz 1 = stärkster Startplatz; ohne Setzplatz wird zugelost.' : ''}</p>
    </div>`;

    const reload = async () => { S.entries = await db.listEntries(tid); S.players = await db.listPlayers(); secEntries(sec); };
    const pickPlayers = async (title, okLabel, preselected = [], withName = false, team = null) => {
      let all = S.players.filter(p => !p.archived && (!p.tournament_id || p.tournament_id === tid) && (!used.has(p.id) || preselected.includes(p.id)));
      const r = await modal({
        title,
        body: `${withName ? `<label>Teamname<input name="tname" value="${esc(team ? team.name : '')}" required></label>` : ''}
          <div class="row"><input name="q" placeholder="Suchen …" style="flex:1"><button type="button" class="btn small" data-new>+ Neuer Spieler</button></div>
          <div class="picklist" data-list></div>`,
        buttons: [{label: 'Abbrechen', value: null}, {label: okLabel, value: 'ok', primary: true}],
        onMount: f => {
          const sel = new Set(preselected);
          const list = f.querySelector('[data-list]');
          const paint = () => {
            const q = f.q.value.trim().toLowerCase();
            const shown = all.filter(p => !q || (p.name + ' ' + (p.nickname || '')).toLowerCase().includes(q))
              .sort((a, b) => (a.is_test === b.is_test ? 0 : a.is_test ? 1 : -1));   // Testspieler ans Ende
            list.innerHTML = shown.length ? shown.map(p => `<label class="check"><input type="checkbox" value="${p.id}" ${sel.has(p.id) ? 'checked' : ''}> ${esc(playerLabel(p))}${p.tournament_id ? ' <span class="badge">nur dieses Turnier</span>' : ''}${p.is_test ? ' <span class="badge test">Test</span>' : ''}</label>`).join('')
              : `<p class="mut small">${all.length ? 'Kein Treffer.' : 'Alle Spieler sind schon eingetragen – lege einen neuen an.'}</p>`;
            list.querySelectorAll('input').forEach(i => i.onchange = () => { i.checked ? sel.add(i.value) : sel.delete(i.value); });
          };
          f.q.oninput = paint;
          f.querySelector('[data-new]').onclick = async () => {
            const p = await editPlayer(db, {name: f.q.value.trim(), tournament_id: tid}, {admin: !!ctx.me.admin});
            if (p) { S.players.push(p); all.unshift(p); sel.add(p.id); f.q.value = ''; paint(); }
          };
          f._sel = sel; paint();
        },
        validate: f => {
          if (withName && !f.tname.value.trim()) return 'Bitte einen Teamnamen eingeben.';
          if (!f._sel.size) return 'Bitte mindestens einen Spieler auswählen.';
          if (withName && f._sel.size < 2) return 'Ein Team braucht mindestens 2 Spieler.';
          return '';
        },
      });
      return r ? {ids: [...r.form._sel], name: withName ? r.form.tname.value.trim() : null} : null;
    };

    const addS = sec.querySelector('#addS');
    if (addS) addS.onclick = async () => {
      const r = await pickPlayers('Einzelspieler hinzufügen', 'Hinzufügen');
      if (!r) return;
      const pm = Object.fromEntries(S.players.map(p => [p.id, p]));
      try {
        // Name im Turnier: Spitzname, wenn gepflegt – sonst der normale Name
        for (const id of r.ids) await db.saveEntry({tournament_id: tid, kind: 'single', name: (pm[id].nickname || '').trim() || pm[id].name}, [id]);
        toast(`${r.ids.length} Startplatz/-plätze hinzugefügt`); reload();
      } catch (e) { toast(errText(e)); }
    };
    const addT = sec.querySelector('#addT');
    if (addT) addT.onclick = async () => {
      const r = await pickPlayers('Team hinzufügen', 'Team anlegen', [], true);
      if (!r) return;
      try { await db.saveEntry({tournament_id: tid, kind: 'team', name: r.name}, r.ids); toast('Team angelegt'); reload(); } catch (e) { toast(errText(e)); }
    };
    sec.querySelectorAll('[data-team]').forEach(b => b.onclick = async () => {
      const e = S.entries.find(x => x.id === b.dataset.team);
      const r = await pickPlayers('Team bearbeiten', 'Speichern', e.player_ids, true, e);
      if (!r) return;
      try { await db.saveEntry({...e, name: r.name}, r.ids); reload(); } catch (err) { toast(errText(err)); }
    });
    // Einzelspieler bearbeiten (Spitzname + Name im Turnier); Teams nach dem Auslosen: nur Name ändern
    sec.querySelectorAll('[data-ename]').forEach(b => b.onclick = async () => {
      const e = S.entries.find(x => x.id === b.dataset.ename);
      const p = e.kind === 'single' && pmap[e.player_ids[0]];
      const canNick = p && (ctx.me.admin || p.tournament_id === tid);   // Spieler der Vereins-Datenbank ändern nur Admins
      const r = await modal({
        title: e.kind === 'team' ? 'Teamname ändern' : 'Einzelspieler bearbeiten',
        body: `${p ? `<p class="small mut">Spieler: <b>${esc(p.name)}</b></p>
            <label>Spitzname <small class="mut">${canNick ? '(wird auch in der Spielerliste gespeichert)' : '(in der Vereins-Datenbank – ändern nur Admins)'}</small><input name="nick" value="${esc(p.nickname || '')}" placeholder="optional" ${canNick ? '' : 'readonly'}></label>` : ''}
          <label>Name im Turnier <small class="mut">(steht so im Baum, am Counter, auf dem TV und am Handy)</small><input name="ename" value="${esc(e.name)}" required></label>
          ${p ? `<div class="row"><button type="button" class="btn small ghost" data-usenick>Spitzname verwenden</button><button type="button" class="btn small ghost" data-usename>Echten Namen verwenden</button></div>` : ''}
          ${locked ? '<p class="small mut">Der Baum ist schon ausgelost – geändert wird nur der Name, Spiele und Ergebnisse bleiben, wie sie sind.</p>' : ''}`,
        buttons: [{label: 'Abbrechen', value: null}, {label: 'Speichern', value: 'ok', primary: true}],
        onMount: f => {
          if (!p) return;
          const auto = () => [p.name, (p.nickname || '').trim()].includes(f.ename.value.trim());
          let follow = auto();   // Name im Turnier folgt dem Spitznamen, solange er nicht von Hand geändert wurde
          f.ename.oninput = () => { follow = false; };
          f.nick.oninput = () => { if (follow) f.ename.value = f.nick.value.trim() || p.name; };
          f.querySelector('[data-usenick]').onclick = () => { f.ename.value = f.nick.value.trim() || p.name; follow = true; };
          f.querySelector('[data-usename]').onclick = () => { f.ename.value = p.name; follow = false; };
        },
        validate: f => f.ename.value.trim() ? '' : 'Bitte einen Namen eingeben.',
      });
      if (!r) return;
      try {
        const nick = p ? r.form.nick.value.trim() : null;
        if (canNick && nick !== (p.nickname || '')) await db.savePlayer({...p, nickname: nick});
        const name = r.form.ename.value.trim();
        if (name !== e.name) await db.patchEntries([e.id], {name});
        toast('Gespeichert'); reload();
      } catch (err) { toast(errText(err)); }
    });
    sec.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      const e = S.entries.find(x => x.id === b.dataset.del);
      if (!await confirmDialog('Startplatz entfernen', `„${e.name}“ aus dem Turnier entfernen? Der Spieler bleibt in der Spielerliste.`, 'Entfernen', true)) return;
      try { await db.deleteEntry(e.id); reload(); } catch (err) { toast(errText(err)); }
    });
    sec.querySelectorAll('[data-ci]').forEach(i => i.onchange = async () => {
      try { await db.patchEntries([i.dataset.ci], {checked_in: i.checked}); S.entries.find(x => x.id === i.dataset.ci).checked_in = i.checked; secEntries(sec); }
      catch (err) { toast(errText(err)); i.checked = !i.checked; }
    });
    sec.querySelectorAll('[data-seed]').forEach(i => i.onchange = async () => {
      const v = i.value ? +i.value : null;
      if (v && S.entries.some(x => x.id !== i.dataset.seed && x.seed === v)) { toast(`Setzplatz ${v} ist schon vergeben.`); i.value = ''; return; }
      try { await db.patchEntries([i.dataset.seed], {seed: v}); S.entries.find(x => x.id === i.dataset.seed).seed = v; } catch (err) { toast(errText(err)); }
    });
    const all = sec.querySelector('#ciAll'), none = sec.querySelector('#ciNone');
    if (all) all.onclick = async () => { await db.patchEntries(active.map(e => e.id), {checked_in: true}); reload(); };
    if (none) none.onclick = async () => { await db.patchEntries(S.entries.map(e => e.id), {checked_in: false}); reload(); };
  }

  /* ================= Scheiben & QR ================= */
  async function secBoards(sec) {
    const counterUrl = b => appUrl('counter.html', {k: b.token});
    const liveUrl = appUrl('live.html', {t: tid});
    sec.innerHTML = `<div class="card stack">
        <div class="row"><b>${S.boards.length} Scheibe(n)</b><div class="spacer"></div>
          <label class="row small">Anzahl <input id="cnt" type="number" min="1" max="40" value="${Math.max(S.boards.length, 8)}" style="width:80px"></label>
          <button class="btn" id="mk">Scheiben anlegen</button>
          <button class="btn primary" id="print" ${S.boards.length ? '' : 'disabled'}>QR-Codes drucken</button></div>
        ${S.boards.length ? `<div class="boards">${S.boards.map(b => `
          <div class="board-card ${b.active ? '' : 'off'}">
            <div class="qr" data-qr="${b.id}"></div>
            <div class="stack" style="flex:1;min-width:0">
              <div class="row"><b>Scheibe ${b.number}</b>${b.active ? '' : '<span class="badge bad">aus</span>'}</div>
              <input value="${esc(b.name || '')}" placeholder="Bezeichnung (optional)" data-name="${b.id}">
              <div class="row">
                <button class="btn ghost small" data-copy="${b.id}">Link kopieren</button>
                <button class="btn ghost small" data-rot="${b.id}">Neuer Code</button>
                <button class="btn ghost small" data-act="${b.id}">${b.active ? 'Deaktivieren' : 'Aktivieren'}</button>
                ${hasBracket() ? '' : `<button class="btn ghost small danger" data-del="${b.id}">Löschen</button>`}
              </div>
            </div>
          </div>`).join('')}</div>` : '<p class="mut">Noch keine Scheiben.</p>'}
        <p class="small mut">Jede Scheibe hat einen eigenen QR-Code für den Counter. Wer ihn scannt, kann ohne Anmeldung die Spiele dieser Scheibe zählen.
          Wird ein Code weitergegeben, erzeuge einen neuen – der alte wird sofort ungültig.</p>
      </div>
      <div class="card stack" style="margin-top:16px">
        <div class="row"><div class="qr" id="liveqr"></div><div class="stack">
          <b>Besucher-QR-Code (Live-Ansicht)</b>
          <span class="small mut">Für Zuschauer: laufende Spiele, Turnierbaum, Statistik – nur lesen. Alternativ auf der Startseite die Turnier-ID <b>${esc(fmtCode(S.t.code))}</b> eingeben.</span>
          <div class="row"><button class="btn ghost small" id="copyLive">Link kopieren</button>
            <a class="btn ghost small" href="${esc(liveUrl)}" target="_blank" rel="noopener">Live-Ansicht öffnen</a></div>
        </div></div>
      </div>
      <div class="card stack" style="margin-top:16px">
        <b>Hallen-Bildschirm</b>
        <span class="small mut">Link und Steuerung für den großen Bildschirm findest du unter <a href="#/turnier/${tid}/halle">Hallen-Bildschirm</a>.</span>
      </div>`;
    const reload = async () => { S.boards = await db.listBoards(tid); secBoards(sec); };
    sec.querySelector('#mk').onclick = async () => {
      const n = +sec.querySelector('#cnt').value;
      const have = new Set(S.boards.map(b => b.number));
      try { for (let i = 1; i <= n; i++) if (!have.has(i)) await db.addBoard(tid, i); reload(); toast('Scheiben angelegt'); } catch (e) { toast(errText(e)); }
    };
    sec.querySelectorAll('[data-name]').forEach(i => i.onchange = () => db.updateBoard(i.dataset.name, {name: i.value.trim() || null}).catch(e => toast(errText(e))));
    sec.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
      try { await navigator.clipboard.writeText(counterUrl(S.boards.find(x => x.id === b.dataset.copy))); toast('Link kopiert'); } catch { toast('Kopieren nicht möglich'); }
    });
    sec.querySelector('#copyLive').onclick = async () => { try { await navigator.clipboard.writeText(liveUrl); toast('Link kopiert'); } catch { toast('Kopieren nicht möglich'); } };
    sec.querySelectorAll('[data-rot]').forEach(b => b.onclick = async () => {
      if (!await confirmDialog('Neuer Zugangscode', 'Der bisherige QR-Code dieser Scheibe wird sofort ungültig. Den neuen Code ausdrucken und auslegen.', 'Neuen Code erzeugen')) return;
      try { await db.rotateToken(b.dataset.rot); reload(); toast('Neuer Code erzeugt'); } catch (e) { toast(errText(e)); }
    });
    sec.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
      const bo = S.boards.find(x => x.id === b.dataset.act);
      const m = bo.active && S.matches.find(x => x.board_id === bo.id && ['queued', 'live'].includes(x.status));
      if (m && m.status === 'live' && !await confirmDialog('Scheibe deaktivieren', `Auf Scheibe ${bo.number} läuft gerade ein Spiel. Es wird dort noch zu Ende gespielt, danach bekommt die Scheibe keine Spiele mehr.`, 'Deaktivieren')) return;
      try {
        await db.updateBoard(bo.id, {active: !bo.active}); reload();
        toast(!bo.active ? `Scheibe ${bo.number} aktiv` : m && m.status === 'queued' ? `Scheibe ${bo.number} deaktiviert – das aufgerufene Spiel ist zurück in der Warteschlange` : `Scheibe ${bo.number} deaktiviert`);
      } catch (e) { toast(errText(e)); }
    });
    sec.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      try { await db.deleteBoard(b.dataset.del); reload(); } catch (e) { toast(errText(e)); }
    });
    sec.querySelector('#print').onclick = () => printQr(S, counterUrl, liveUrl);
    // QR-Codes zeichnen
    try {
      for (const b of S.boards) { const el = sec.querySelector(`[data-qr="${b.id}"]`); if (el && b.token) el.innerHTML = await qrSvg(counterUrl(b), 3); }
      sec.querySelector('#liveqr').innerHTML = await qrSvg(liveUrl, 3);
    } catch (e) { toast(errText(e)); }
  }

  /* ================= Auslosung & Turnierbaum ================= */
  function secBracket(sec) {
    if (hasBracket()) return bracketExisting(sec);
    const t = S.t;
    const parts = S.entries.filter(e => e.checked_in && !e.withdrawn);
    const seeded = t.seeding === 'manual' ? parts.filter(e => e.seed).sort((a, b) => a.seed - b.seed).map(e => e.id) : [];
    const min = t.format === 'double_ko' ? 3 : 2;
    const doDraw = () => {
      const order = drawOrder(parts.map(e => e.id), seeded);
      const bracket = generateBracket({format: t.format, entries: order, grandFinalReset: t.grand_final_reset, thirdPlace: t.third_place});
      S.preview = {bracket, formats: defaultFormats(bracket), state: initState(bracket)};
      secBracket(sec);
    };
    if (!S.preview) {
      sec.innerHTML = `<div class="card stack">
        <h2>Auslosung</h2>
        <p><b>${parts.length}</b> eingecheckte Startplätze${seeded.length ? `, davon <b>${seeded.length}</b> gesetzt` : ''}.
          ${t.seeding === 'manual' ? 'Gesetzte Startplätze bekommen feste Positionen, der Rest wird zugelost.' : 'Alle Positionen werden zufällig gelost.'}</p>
        ${parts.length < min ? `<p class="err">Für ${FORMAT_LABEL[t.format]} braucht es mindestens ${min} eingecheckte Startplätze (unter „Startplätze“).</p>` : ''}
        <div><button class="btn primary" id="draw" ${parts.length < min ? 'disabled' : ''}>Auslosen (Vorschau)</button></div>
        <p class="small mut">Die Vorschau kannst du beliebig oft neu auslosen. Erst „Festschreiben“ legt den Turnierbaum an.</p>
      </div>`;
      const d = sec.querySelector('#draw'); if (d) d.onclick = doDraw;
      return;
    }
    const {bracket, formats, state} = S.preview;
    const byes = state.matches.filter(m => m.status === 'bye' && m.round_key === 'W1').length;
    sec.innerHTML = `<div class="card stack">
        <div class="row"><h2 style="margin:0">Vorschau</h2><div class="spacer"></div>
          <button class="btn" id="redraw">Neu auslosen</button><button class="btn ghost" id="cancel">Verwerfen</button>
          <button class="btn primary" id="commit">Festschreiben</button></div>
        <p class="small mut">${parts.length} Startplätze im ${bracket.matches.filter(m => m.round_key === 'W1').length * 2}er-Baum${byes ? `, ${byes} Freilos(e) in Runde 1` : ''}.
          Formate je Runde unten anpassen – sie lassen sich auch während des Turniers noch ändern.</p>
      </div>
      ${formatTable(bracket.rounds, formats, true)}
      ${treeCard(renderBracket(bracket.rounds, viewFromEngine(state, names()), {formats, showSeeds: true, hideByes: false}))}`;
    wireTree(sec);
    sec.querySelector('#redraw').onclick = doDraw;
    sec.querySelector('#cancel').onclick = () => { S.preview = null; secBracket(sec); };
    sec.querySelectorAll('[data-fs],[data-fl]').forEach(sel => sel.onchange = () => {
      const k = sel.dataset.fs || sel.dataset.fl;
      formats[k] = {sets: +sec.querySelector(`[data-fs="${k}"]`).value, legs: +sec.querySelector(`[data-fl="${k}"]`).value};
      secBracket(sec);
    });
    sec.querySelector('#commit').onclick = async () => {
      if (!await confirmDialog('Auslosung festschreiben', 'Der Turnierbaum wird so angelegt. Danach sind Startplätze und Modus gesperrt (zurück geht es nur über „Baum verwerfen“, solange noch kein Spiel gespielt wurde).', 'Festschreiben')) return;
      try {
        await db.createBracket(tid, {rounds: bracket.rounds, matches: bracket.matches}, formats);
        if (S.t.status === 'draft') S.t = await db.saveTournament({id: tid, status: 'checkin'});
        // neue Auslosung: die Show hat davon noch nichts gezeigt
        if (S.t.screen && S.t.screen.revealed) S.t = await db.saveTournament({id: tid, screen: {...S.t.screen, revealed: 0, step: 0, auto: false}});
        S.preview = null; await load(); toast('Turnierbaum angelegt'); draw();
      } catch (e) { toast(errText(e)); }
    };
  }

  function formatTable(rounds, formats, editable, roundIds = null) {
    const legOpts = cur => Array.from({length: 9}, (_, i) => i + 1).map(n => `<option value="${n}" ${n === cur ? 'selected' : ''}>${n} (Best of ${2 * n - 1})</option>`).join('');
    const setOpts = cur => [0, 1, 2, 3, 4, 5].map(n => `<option value="${n}" ${n === cur ? 'selected' : ''}>${n ? `${n} (Best of ${2 * n - 1})` : 'ohne Sets'}</option>`).join('');
    return `<div class="card stack" style="margin-top:16px"><h2>Spielformat je Runde</h2>
      <table class="tbl"><thead><tr><th>Runde</th><th>Sets zum Sieg</th><th>Legs zum Sieg ${'(je Set)'}</th><th class="hide-sm">Ergibt</th>${roundIds ? '<th title="Spiele dieser Runde werden nicht automatisch aufgerufen">Erst nach Freigabe</th><th></th>' : ''}</tr></thead><tbody>
      ${rounds.map(r => { const f = formats[r.key]; return `<tr><td><b>${esc(r.name)}</b></td>
        <td><select data-fs="${r.key}" ${editable ? '' : 'disabled'}>${setOpts(f.sets)}</select></td>
        <td><select data-fl="${r.key}" ${editable ? '' : 'disabled'}>${legOpts(f.legs)}</select></td>
        <td class="hide-sm small mut">${esc(formatLabel(f))}</td>
        ${roundIds ? `<td><label class="check" style="flex-direction:row;gap:6px;align-items:center"><input type="checkbox" data-rel="${r.id}" ${r.needs_release ? 'checked' : ''}> 🔒</label></td>
          <td><button class="btn small" data-fsave="${r.key}" hidden>Übernehmen</button></td>` : ''}</tr>`; }).join('')}
      </tbody></table>
      <p class="small mut">„Legs zum Sieg“ = so viele Legs braucht man (first to). Mit Sets gilt die Zahl je Set.${roundIds ? ' <b>„Erst nach Freigabe“</b>: Spiele dieser Runde werden nicht automatisch einer Scheibe zugewiesen – z. B. für Walk-ons im Halbfinale/Finale. Freigeben im Spielbetrieb, auf Wunsch direkt auf eure Hauptscheibe.' : ''}</p></div>`;
  }

  /* Turnierbaum mit Größenregler: „Ganzer Baum“ passt ihn an die Breite an, die Größe bleibt auf dem Gerät gespeichert */
  const TZ_KEY = 'dart-admin-tree-zoom';
  const treeZoom = () => { try { return Math.min(1, Math.max(.3, +localStorage.getItem(TZ_KEY) || 1)); } catch { return 1; } };
  function treeCard(html) {
    const z = treeZoom();
    return `<div class="card tree-card" style="margin-top:16px">
      <div class="row tree-tools"><span class="small mut">Größe</span>
        <input type="range" min="30" max="100" step="5" value="${Math.round(z * 100)}" data-tz aria-label="Größe des Turnierbaums">
        <b class="small" data-tzv>${Math.round(z * 100)} %</b>
        <button class="btn ghost small" data-tzfit>Ganzer Baum</button><button class="btn ghost small" data-tz100>100 %</button></div>
      <div class="tree-scroll"><div class="tree-zoom" style="zoom:${z}">${html}</div></div></div>`;
  }
  function wireTree(sec) {
    const box = sec.querySelector('.tree-zoom'); if (!box) return;
    const range = sec.querySelector('[data-tz]'), val = sec.querySelector('[data-tzv]');
    const set = z => {
      z = Math.min(1, Math.max(.3, Math.round(z * 100) / 100));
      box.style.zoom = z; range.value = Math.round(z * 100); val.textContent = Math.round(z * 100) + ' %';
      try { localStorage.setItem(TZ_KEY, z); } catch { /* privat */ }
      requestAnimationFrame(() => drawBracketLines(sec));
    };
    range.oninput = () => set(+range.value / 100);
    sec.querySelector('[data-tz100]').onclick = () => set(1);
    sec.querySelector('[data-tzfit]').onclick = () => {
      const scroll = sec.querySelector('.tree-scroll'), old = box.style.zoom;
      box.style.zoom = 1; const w = box.scrollWidth; box.style.zoom = old;
      set((scroll.clientWidth - 4) / w);
    };
    requestAnimationFrame(() => drawBracketLines(sec));
  }

  function bracketExisting(sec) {
    const formats = Object.fromEntries(S.rounds.map(r => [r.key, {sets: r.sets_to_win, legs: r.legs_to_win}]));
    const boards = Object.fromEntries(S.boards.map(b => [b.id, b.number]));
    const canStart = !['running', 'finished'].includes(S.t.status);
    sec.innerHTML = `<div class="card stack">
        <div class="row"><h2 style="margin:0">Turnierbaum</h2><div class="spacer"></div>
          ${!started() ? `<button class="btn ghost danger" id="discard">Baum verwerfen</button>` : ''}
          ${canStart ? `<button class="btn primary" id="start" ${S.boards.some(b => b.active) ? '' : 'disabled'}>Turnier starten</button>` : ''}</div>
        ${canStart ? `<p class="small mut">„Turnier starten“ belegt die freien Scheiben mit den ersten Spielen und schaltet die Live-Ansicht für die Zuschauer frei – bis dahin sehen Handys und Hallen-Bildschirm keine Paarungen (außer in der Auslosungs-Show). Also: erst die Show, dann starten. ${S.boards.some(b => b.active) ? '' : '<b>Lege vorher Scheiben an.</b>'}</p>` : ''}
      </div>
      ${formatTable(S.rounds, formats, true, true)}
      ${treeCard(renderBracket(S.rounds, viewFromDb(S.rounds, S.matches, names(), boards), {clickable: true}))}`;
    wireTree(sec);
    sec.querySelectorAll('[data-fs],[data-fl]').forEach(sel => sel.onchange = () => {
      const k = sel.dataset.fs || sel.dataset.fl; sec.querySelector(`[data-fsave="${k}"]`).hidden = false;
    });
    sec.querySelectorAll('[data-fsave]').forEach(b => b.onclick = async () => {
      const k = b.dataset.fsave, r = S.rounds.find(x => x.key === k);
      const sets = +sec.querySelector(`[data-fs="${k}"]`).value, legs = +sec.querySelector(`[data-fl="${k}"]`).value;
      try {
        const kept = await db.setRoundFormat(r.id, sets, legs);
        S.rounds = await db.listRounds(tid);
        toast(kept ? `Gespeichert – ${kept} laufende/beendete(s) Spiel(e) behalten das alte Format` : 'Format gespeichert');
        bracketExisting(sec);
      } catch (e) { toast(errText(e)); }
    });
    sec.querySelectorAll('[data-rel]').forEach(cb => cb.onchange = async () => {
      try {
        await db.setRoundRelease(cb.dataset.rel, cb.checked);
        await load(); const r = S.rounds.find(x => x.id === cb.dataset.rel);
        toast(cb.checked ? `${r?.name || 'Runde'}: startet erst nach Freigabe` : `${r?.name || 'Runde'}: wird wieder automatisch aufgerufen`);
      } catch (e) { cb.checked = !cb.checked; toast(errText(e)); }
    });
    const disc = sec.querySelector('#discard');
    if (disc) disc.onclick = async () => {
      if (!await confirmDialog('Baum verwerfen', 'Alle Spiele werden gelöscht, die Auslosung kann neu gemacht werden.', 'Verwerfen', true)) return;
      try { await db.discardBracket(tid); S.t = await db.saveTournament({id: tid, status: 'draft'}); await load(); draw(); } catch (e) { toast(errText(e)); }
    };
    const st = sec.querySelector('#start');
    if (st) st.onclick = async () => {
      const sc = S.t.screen || {}, n = S.matches.filter(m => m.bracket === 'W' && m.round_no === 1).length;
      const shown = Math.max(sc.revealed || 0, sc.mode === 'draw' ? drawTarget(sc, n) : 0);
      const msg = 'Die ersten Spiele werden auf die Scheiben verteilt und erscheinen dort im Counter. Gleichzeitig wird die Live-Ansicht für die Zuschauer freigeschaltet (Turnierbaum, Mein Spieler, laufende Spiele).'
        + (shown < n ? `<br><br><b>Achtung:</b> Die Auslosungs-Show hat erst ${shown} von ${n} Paarungen gezeigt. Nach dem Start sieht jeder die komplette Auslosung am Handy.` : '');
      if (!await modal({title: 'Turnier starten', body: `<p>${msg}</p>`, buttons: [{label: 'Abbrechen', value: null}, {label: shown < n ? 'Trotzdem starten' : 'Starten', value: 'ok', primary: true, danger: shown < n}]})) return;
      try { await db.startTournament(tid); await load(); toast('Turnier läuft!'); location.hash = `#/turnier/${tid}/spielbetrieb`; } catch (e) { toast(errText(e)); }
    };
  }

  /* ================= Spielbetrieb ================= */
  function secPlay(sec) {
    const nm = names();
    const rmap = Object.fromEntries(S.rounds.map(r => [r.id, r]));
    const score = m => (m.sets_to_win || 0) > 0 ? `${m.sets_a}:${m.sets_b} Sets (${m.legs_a}:${m.legs_b})` : `${m.legs_total_a}:${m.legs_total_b}`;
    const vs = m => `<b>${esc(nm[m.entry_a] || '?')}</b> <span class="mut">gegen</span> <b>${esc(nm[m.entry_b] || '?')}</b>`;
    if (!hasBracket()) { sec.innerHTML = `<div class="card mut">Noch kein Turnierbaum – zuerst unter „Auslosung & Baum“ auslosen.</div>`; return; }
    const onBoard = Object.fromEntries(S.matches.filter(m => ['queued', 'live'].includes(m.status) && m.board_id).map(m => [m.board_id, m]));
    // Runden „erst nach Freigabe“ (Walk-on): bereite Spiele warten, bis die Turnierleitung sie freigibt
    const isHeld = m => m.status === 'ready' && !m.released && !!rmap[m.round_id]?.needs_release;
    const held = S.matches.filter(isHeld).sort((a, b) => (rmap[a.round_id]?.sched ?? 0) - (rmap[b.round_id]?.sched ?? 0) || a.position - b.position);
    const holdRounds = S.rounds.filter(r => r.needs_release);
    const waiting = S.matches.filter(m => (m.status === 'ready' && !isHeld(m)) || (m.status === 'queued' && !m.board_id))
      .sort((a, b) => (rmap[a.round_id]?.sched ?? 0) - (rmap[b.round_id]?.sched ?? 0) || a.position - b.position);
    const allDone = S.matches.filter(m => m.status === 'done').sort((a, b) => (b.finished_at || '').localeCompare(a.finished_at || ''));
    const done = S.showAllDone ? allDone : allDone.slice(0, 12);
    // Pausen (z. B. Arzttermin): pausierte Startplätze werden nicht aufgerufen
    const now = Date.now(), FOREVER = '9999-12-31T00:00:00Z';
    const pausedUntil = id => { const e = S.entries.find(x => x.id === id); const t = e && e.paused_until ? Date.parse(e.paused_until) : 0; return t > now ? t : 0; };
    const untilText = t => t > Date.parse('9000-01-01') ? 'bis auf Weiteres' : `bis ${new Date(t).toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'})} Uhr`;
    const paused = S.entries.filter(e => pausedUntil(e.id)).sort((a, b) => pausedUntil(a.id) - pausedUntil(b.id));
    const mPause = m => [m.entry_a, m.entry_b].filter(id => pausedUntil(id));
    // noch im Turnier = hat ein offenes Spiel (wartend, aufgerufen, später)
    const stillIn = new Set(S.matches.filter(m => !['done', 'bye', 'skipped'].includes(m.status)).flatMap(m => [m.entry_a, m.entry_b]).filter(Boolean));
    const freeBoards = S.boards.filter(b => b.active && !onBoard[b.id]);
    // Anzahl echter Spiele: K.O. n-1 (+ Platz 3), Doppel-K.O. 2n-2 (+ Entscheidungsspiel, falls nötig)
    const n = new Set(S.matches.filter(m => m.bracket === 'W' && m.round_no === 1).flatMap(m => [m.entry_a, m.entry_b]).filter(Boolean)).size;
    const gf2 = S.matches.find(m => m.conditional);
    const totalPlay = S.t.format === 'double_ko' ? 2 * n - 2 + (gf2 && !['pending', 'skipped'].includes(gf2.status) ? 1 : 0)
      : n - 1 + (S.matches.some(m => m.bracket === 'P3') ? 1 : 0);
    sec.innerHTML = `
      ${S.t.status !== 'running' && S.t.status !== 'finished' ? `<div class="card stack"><p>Das Turnier ist noch nicht gestartet.</p><div><a class="btn primary" href="#/turnier/${tid}/baum">Zum Start</a></div></div>` : ''}
      ${S.t.status === 'finished' ? `<div class="card"><b>Turnier beendet.</b></div>` : ''}
      <div class="row" style="margin:12px 0"><span class="mut">${S.matches.filter(m => m.status === 'done').length} von ${totalPlay} Spielen beendet</span><div class="spacer"></div>
        <button class="btn" id="assign" ${freeBoards.length && waiting.length && S.t.status === 'running' ? '' : 'disabled'}>Freie Scheiben belegen</button></div>
      <div class="boards">${S.boards.filter(b => b.active).map(b => { const m = onBoard[b.id]; return `
        <div class="board-card play ${m ? 'st-' + m.status : 'free'}"><div class="stack" style="flex:1;min-width:0">
          <div class="row"><b>Scheibe ${b.number}</b>${b.name ? `<span class="mut small">${esc(b.name)}</span>` : ''}<div class="spacer"></div>
            <span class="badge">${m ? (m.status === 'live' ? 'läuft' : 'aufgerufen') : 'frei'}</span></div>
          ${m ? `<div>${vs(m)}</div><div class="small mut">${esc(rmap[m.round_id]?.name || '')} · ${matchLabel(m.key)}${m.status === 'live' ? ' · ' + score(m) : ''}</div>
            <div class="small since" data-since="${esc(m.status === 'live' ? m.started_at || '' : m.queued_at || '')}" data-kind="${m.status}"></div>
            <div class="row"><button class="btn small" data-res="${m.id}">Ergebnis eintragen</button>
            ${m.status === 'queued' ? `<button class="btn ghost small" data-unq="${m.id}">Von Scheibe nehmen</button>` : ''}</div>`
          : `<div class="mut small">${waiting.some(m => !mPause(m).length) ? 'wartet auf Zuweisung' : waiting.length ? 'nur Spiele mit pausierten Spielern warten' : held.length ? 'nur Spiele, die auf Freigabe warten' : 'kein spielbereites Spiel'}</div>`}
        </div></div>`; }).join('')}</div>
      ${holdRounds.length && S.t.status !== 'finished' ? `<div class="card stack hold-card" style="margin-top:16px"><div class="row"><h2 style="margin:0">🔒 Wartet auf Freigabe (${held.length})</h2><div class="spacer"></div>
          <a class="small" href="#/turnier/${tid}/baum">Runden einstellen</a></div>
        ${held.length ? `<table class="tbl"><tbody>${held.map(m => `<tr><td>${vs(m)}<div class="small mut">${esc(rmap[m.round_id]?.name || '')} · ${matchLabel(m.key)}</div></td>
          <td class="act"><div class="row" style="justify-content:flex-end">
            <button class="btn primary small" data-release="${m.id}">Freigeben …</button></div></td></tr>`).join('')}</tbody></table>`
          : `<p class="small mut">${esc(holdRounds.map(r => r.name).join(', '))} ${holdRounds.length > 1 ? 'starten' : 'startet'} erst nach Freigabe. Sobald die Gegner feststehen, erscheinen die Spiele hier.</p>`}</div>` : ''}
      <div class="card stack" style="margin-top:16px"><div class="row"><h2 style="margin:0">Pausen</h2><div class="spacer"></div>
          <button class="btn small" id="pauseAdd" ${S.t.status === 'finished' ? 'disabled' : ''}>Startplatz pausieren …</button></div>
        ${paused.length ? `<table class="tbl"><tbody>${paused.map(e => `<tr><td><b>${esc(e.name)}</b> <span class="badge pause">Pause ${untilText(pausedUntil(e.id))}</span></td>
          <td class="act"><div class="row" style="justify-content:flex-end"><button class="btn small" data-back="${e.id}">Ist zurück</button></div></td></tr>`).join('')}</tbody></table>`
          : '<p class="small mut">Muss jemand zwischendurch weg (z. B. Arzttermin), hier pausieren: Seine Spiele werden so lange nicht aufgerufen, die Scheiben bekommen die nächsten Spiele. Danach kommt sein Spiel als Nächstes dran.</p>'}</div>
      <div class="card stack" style="margin-top:16px"><h2>Warteschlange (${waiting.length})</h2>
        ${waiting.length ? `<table class="tbl"><tbody>${waiting.map(m => `<tr class="${mPause(m).length ? 'paused' : ''}"><td>${vs(m)}<div class="small mut">${esc(rmap[m.round_id]?.name || '')} · ${matchLabel(m.key)}</div>
            ${mPause(m).map(id => `<span class="badge pause">${esc(nm[id])}: Pause ${untilText(pausedUntil(id))}</span>`).join(' ')}</td>
          <td class="act"><div class="row" style="justify-content:flex-end">
            ${freeBoards.length ? `<select data-to="${m.id}"><option value="">Scheibe …</option>${freeBoards.map(b => `<option value="${b.id}">Scheibe ${b.number}</option>`).join('')}</select>` : ''}
            <button class="btn ghost small" data-res="${m.id}">Ergebnis</button></div></td></tr>`).join('')}</tbody></table>`
        : '<p class="mut small">Keine wartenden Spiele.</p>'}</div>
      <div class="card stack" style="margin-top:16px"><div class="row"><h2 style="margin:0">${S.showAllDone ? 'Alle Ergebnisse' : 'Zuletzt beendet'}</h2><div class="spacer"></div>
          ${allDone.length > 12 ? `<button class="btn ghost small" id="allDone">${S.showAllDone ? 'Nur die letzten 12' : `Alle ${allDone.length} anzeigen`}</button>` : ''}</div>
        ${done.length ? `<table class="tbl"><tbody>${done.map(m => `<tr><td data-sum="${m.id}" title="Spielzusammenfassung">${esc(nm[m.entry_a])} <b>${score(m)}</b> ${esc(nm[m.entry_b])}
          <div class="small mut">${esc(rmap[m.round_id]?.name || '')} · Sieger: ${esc(nm[m.winner] || '')}${m.result_source === 'admin' ? ' · von Hand' : m.result_source === 'walkover' ? ' · kampflos' : ''}</div></td>
          <td style="text-align:right"><button class="btn ghost small" data-res="${m.id}">Korrigieren</button></td></tr>`).join('')}</tbody></table>`
        : '<p class="mut small">Noch keine Ergebnisse.</p>'}</div>`;
    const ad = sec.querySelector('#allDone'); if (ad) ad.onclick = () => { S.showAllDone = !S.showAllDone; secPlay(sec); };

    sec.querySelectorAll('[data-release]').forEach(b => b.onclick = async () => {
      const m = S.matches.find(x => x.id === b.dataset.release); if (!m) return;
      const act = S.boards.filter(x => x.active).sort((a, c) => a.number - c.number);
      const opt = bo => {
        const o = onBoard[bo.id];
        const info = !o ? 'frei' : o.status === 'live' ? `läuft: ${nm[o.entry_a] || '?'} – ${nm[o.entry_b] || '?'}` : `aufgerufen: ${nm[o.entry_a] || '?'} – ${nm[o.entry_b] || '?'} (geht zurück in die Warteschlange)`;
        return `<label class="check rel-opt ${o && o.status === 'live' ? 'off' : ''}"><input type="radio" name="b" value="${bo.id}" ${o && o.status === 'live' ? 'disabled' : ''}> <b>Scheibe ${bo.number}</b>${bo.name ? ' ' + esc(bo.name) : ''} <span class="small mut">– ${esc(info)}</span></label>`;
      };
      const r = await modal({
        title: 'Spiel freigeben',
        body: `<p><b>${esc(nm[m.entry_a] || '?')}</b> gegen <b>${esc(nm[m.entry_b] || '?')}</b><br><span class="small mut">${esc(rmap[m.round_id]?.name || '')}</span></p>
          <div class="stack" style="gap:6px"><label class="check rel-opt"><input type="radio" name="b" value="" checked> <b>Nächste freie Scheibe</b> <span class="small mut">– automatisch</span></label>
          ${act.map(opt).join('')}</div>
          <p class="small mut">Danach erscheint das Spiel im Counter der Scheibe und als Aufruf auf dem Hallen-Bildschirm.</p>`,
        buttons: [{label: 'Abbrechen', value: null}, {label: 'Freigeben', value: 'ok', primary: true}],
      });
      if (!r) return;
      const board = r.form.b.value || null;
      try {
        await db.releaseMatch(m.id, board); await refresh();
        const now = S.matches.find(x => x.id === m.id), bn = now && now.board_id ? S.boards.find(x => x.id === now.board_id)?.number : null;
        toast(bn ? `Freigegeben – Scheibe ${bn}` : 'Freigegeben – kommt an die nächste freie Scheibe');
      } catch (e) { toast(errText(e)); }
    });
    sec.querySelectorAll('[data-back]').forEach(b => b.onclick = async () => {
      try { await db.pauseEntry(b.dataset.back, null); await refresh(); toast('Zurückgemeldet – sein Spiel kommt als Nächstes dran'); } catch (e) { toast(errText(e)); }
    });
    sec.querySelector('#pauseAdd').onclick = async () => {
      const cands = S.entries.filter(e => stillIn.has(e.id) && !pausedUntil(e.id)).sort((a, b) => a.name.localeCompare(b.name));
      if (!cands.length) return toast('Kein Startplatz mit offenen Spielen.');
      const d = new Date(Date.now() + 60 * 60000); d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
      const hhmm = d.toTimeString().slice(0, 5);
      const r = await modal({
        title: 'Startplatz pausieren',
        body: `<label>Wer?<select name="e">${cands.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></label>
          <label class="check" style="margin-top:10px"><input type="radio" name="how" value="time" checked> bis <input name="t" type="time" value="${hhmm}" style="width:auto;margin-left:6px"> Uhr</label>
          <label class="check"><input type="radio" name="how" value="open"> bis ich ihn zurückmelde</label>
          <p class="small mut">Ein schon aufgerufenes, aber noch nicht begonnenes Spiel wird von der Scheibe genommen. Ein laufendes Spiel bleibt unberührt. Nach Ablauf der Zeit (oder mit „Ist zurück“) kommt sein Spiel als Nächstes dran.</p>`,
        buttons: [{label: 'Abbrechen', value: null}, {label: 'Pausieren', value: 'ok', primary: true}],
        onMount: f => { f.t.onfocus = () => { f.how.value = 'time'; }; },
      });
      if (!r) return;
      const f = r.form; let until = FOREVER;
      if (f.how.value === 'time') {
        if (!f.t.value) return toast('Bitte eine Uhrzeit angeben.');
        const [h, mi] = f.t.value.split(':').map(Number); const t = new Date(); t.setHours(h, mi, 0, 0);
        if (t.getTime() <= Date.now()) t.setDate(t.getDate() + 1);   // z. B. 0:30 kurz vor Mitternacht → morgen
        until = t.toISOString();
      }
      try { await db.pauseEntry(f.e.value, until); await refresh(); toast('Pausiert'); } catch (e) { toast(errText(e)); }
    };
    // Abgelaufene Pausen: Scheiben automatisch neu belegen, solange diese Seite offen ist
    // Wartezeit seit Aufruf / Spieldauer: alle 20 s aktualisieren, ab 5 Min. ohne Start rot markieren
    const ticks = () => {
      if (!document.body.contains(sec)) return clearInterval(secPlay.clock);
      sec.querySelectorAll('.since[data-since]').forEach(el => {
        const t0 = Date.parse(el.dataset.since); if (!t0) { el.textContent = ''; return; }
        const min = Math.max(0, Math.floor((Date.now() - t0) / 60000)), card = el.closest('.board-card');
        if (el.dataset.kind === 'live') { el.textContent = `läuft seit ${min} Min.`; el.className = 'small since mut'; return; }
        const late = min >= 5;
        el.textContent = `aufgerufen vor ${min < 1 ? 'weniger als 1' : min} Min.${late ? ' – noch nicht gestartet. Spieler ausrufen?' : ''}`;
        el.className = 'small since ' + (late ? 'late' : 'mut');
        if (card) card.classList.toggle('late', late);
      });
    };
    clearInterval(secPlay.clock); ticks(); secPlay.clock = setInterval(ticks, 20000);
    clearTimeout(secPlay.timer);
    const nextEnd = paused.length ? Math.min(...paused.map(e => pausedUntil(e.id))) : 0;
    if (nextEnd && nextEnd - Date.now() < 864e5) secPlay.timer = setTimeout(async () => {
      if (!document.body.contains(sec)) return;
      try { if (S.t.status === 'running') await db.assignBoards(tid); await refresh(); } catch { /* nächster Versuch beim nächsten Aufruf */ }
    }, Math.max(1000, nextEnd - Date.now() + 1500));
    sec.querySelector('#assign').onclick = async () => { try { await db.assignBoards(tid); await refresh(); } catch (e) { toast(errText(e)); } };
    sec.querySelectorAll('[data-to]').forEach(s => s.onchange = async () => {
      if (!s.value) return;
      try { await db.setMatchBoard(s.dataset.to, s.value); await refresh(); } catch (e) { toast(errText(e)); }
    });
    sec.querySelectorAll('[data-unq]').forEach(b => b.onclick = async () => { try { await db.setMatchBoard(b.dataset.unq, null); await refresh(); } catch (e) { toast(errText(e)); } });
    sec.querySelectorAll('[data-res]').forEach(b => b.onclick = () => resultDialog(S.matches.find(m => m.id === b.dataset.res)));
  }

  /* ================= Hallen-Bildschirm ================= */
  function secScreen(sec) {
    const sc = S.t.screen || {mode: 'auto'};
    const RANK_OPTS = [['average', '3-Dart-Average'], ['n180', '180er'], ['finishes', 'Höchste Finishes'], ['n140', '140+ Aufnahmen'], ['n100', '100+ Aufnahmen'],
      ['highest', 'Höchste Aufnahme'], ['bestLeg', 'Bestes Leg'], ['bestMatchAverage', 'Bester Average in einem Spiel'], ['first9', 'First-9-Average'], ['checkoutRate', 'Checkout-Quote']];
    const ranksSel = Array.isArray(sc.ranks) && sc.ranks.length ? sc.ranks : DEFAULT_RANKS;
    let flow = normFlow(sc);
    const isAuto = sc.mode === 'auto' || sc.mode === 'auto2' || !sc.mode;
    const url = appUrl('tv.html', {t: tid});
    const nm = names(), rm = Object.fromEntries(S.rounds.map(r => [r.id, r]));
    const ST = {live: 'läuft', queued: 'aufgerufen', ready: 'wartet', done: 'beendet'};
    const choices = S.matches.filter(m => ST[m.status] && m.entry_a && m.entry_b)
      .sort((a, b) => ['live', 'queued', 'ready', 'done'].indexOf(a.status) - ['live', 'queued', 'ready', 'done'].indexOf(b.status) || (rm[b.round_id]?.sort ?? 0) - (rm[a.round_id]?.sort ?? 0));
    // Ansichten nach Einsatz gruppiert; das Mini-Schema zeigt grob den Aufbau
    const MODE_GROUPS = [
      ['Alle Scheiben auf einen Blick', 'Für den Spielbetrieb mit vielen Scheiben: jedes laufende Spiel ist ständig zu sehen, dazu „Jetzt an die Scheibe“ (aufgerufen) und „Gleich dran“.', [
        ['wall', 'Scheibenwand', 'Je Scheibe eine Kachel: beide Spieler nebeneinander mit großem Rest, Legs, Checkout-Weg'],
        ['table', 'Anzeigetafel', 'Je Scheibe eine Zeile wie im Stadion; rechts Aufrufe, wechselnde Ranglisten, QR-Code – am besten lesbar auf Entfernung'],
        ['band', 'Scheibenwand + Laufband', 'Kacheln mit sehr großem Rest, unten Aufrufe und ein Ticker mit 180ern, High Finishes und Ergebnissen'],
        ['spot', 'Spotlight + Laufband', 'Ein Spiel groß mit Statistik – Matchdarts und Checkouts zuerst, sonst reihum –, alle Scheiben kompakt daneben, unten Aufrufe und Ticker'],
      ]],
      ['Im Wechsel', 'Mehrere Ansichten nacheinander – Abfolge und Dauer unten einstellbar.', [
        ['auto', 'Turnierbetrieb', 'Die unten gewählten Ansichten im Wechsel, jede so lange wie eingestellt'],
      ]],
      ['Einzelansichten', 'Für besondere Momente.', [
        ['draw', 'Auslosungs-Show', 'Paarungen der 1. Runde einzeln aus dem Lostopf ziehen – mit Spannung'],
        ['queue', 'Warteschlange', 'Nur: wer an welche Scheibe muss und wer gleich dran ist'],
        ['stage', 'Bühne / Finale', 'Ein Spiel groß mit Live-Score und direktem Vergleich'],
        ['stats', 'Ranglisten', 'Die unten gewählten Ranglisten'],
        ['message', 'Ansage', 'Eigener Text, z. B. Pause oder Siegerehrung'],
      ]],
    ];
    sec.innerHTML = `<div class="card stack">
        <div class="row"><b>Bildschirm-Adresse</b><div class="spacer"></div>
          <a class="btn small" href="${esc(url)}" target="_blank" rel="noopener">Öffnen</a><button class="btn ghost small" id="copyTv">Link kopieren</button></div>
        <p class="small mut">Einmal am Rechner/TV-Stick des Hallen-Bildschirms öffnen und doppelklicken (Vollbild). Danach steuerst du von hier aus – der Bildschirm wechselt innerhalb von etwa einer Sekunde.</p>
      </div>
      <div class="card stack" style="margin-top:16px">
        <h2>Was soll der Bildschirm zeigen?</h2>
        ${MODE_GROUPS.map(([g, gd, ms]) => `<div class="mode-group"><h3>${esc(g)}</h3><p class="small mut">${esc(gd)}</p>
          <div class="screen-modes">${ms.map(([k, l, d]) => `<button class="screen-btn ${(k === 'auto' ? isAuto : sc.mode === k) ? 'on' : ''}" data-mode="${k}"><i class="sm-thumb t-${k}" aria-hidden="true">${'<s></s>'.repeat({wall: 8, table: 8, band: 8, spot: 5, auto: 3, queue: 4, stage: 2, stats: 3, draw: 4, message: 1}[k] || 1)}</i><b>${l}</b><span>${d}</span></button>`).join('')}</div></div>`).join('')}
        <div id="modeopts"></div>
      </div>
      <div class="card stack" style="margin-top:16px">
        <h2>Turnierbetrieb: Ansichten und Anzeigedauer</h2>
        <p class="small mut">Häkchen = wird gezeigt, Reihenfolge mit den Pfeilen, Sekunden = wie lange die Ansicht stehen bleibt. Ansichten ohne Inhalt (z. B. noch keine Ranglisten) werden übersprungen. „An die Scheibe“ steht immer rechts – außer bei Scheibenwand und Anzeigetafel, die ihre Aufrufe selbst zeigen.</p>
        <div class="flow-list">${flow.map((f, i) => `<div class="flow-row ${f.on ? '' : 'off'}">
          <label class="check"><input type="checkbox" data-fon="${i}" ${f.on ? 'checked' : ''}> <span><b>${esc(FLOW_OPTS[f.k].label)}</b><small class="mut">${esc(FLOW_OPTS[f.k].desc)}</small></span></label>
          <span class="flow-sec"><input type="number" min="${MIN_SEC}" max="${MAX_SEC}" step="1" value="${f.sec}" data-fsec="${i}" aria-label="Sekunden ${esc(FLOW_OPTS[f.k].label)}"> s${FLOW_OPTS[f.k].per ? ` <small class="mut">${FLOW_OPTS[f.k].per}</small>` : ''}</span>
          <span class="flow-mv"><button class="btn ghost small" data-fup="${i}" ${i ? '' : 'disabled'} aria-label="nach oben">↑</button><button class="btn ghost small" data-fdn="${i}" ${i < flow.length - 1 ? '' : 'disabled'} aria-label="nach unten">↓</button></span>
        </div>`).join('')}</div>
        <p class="small mut" id="flowSum"></p>
      </div>
      <div class="card stack" style="margin-top:16px">
        <h2>Ranglisten auf dem Bildschirm</h2>
        <p class="small mut">Welche Listen zeigen der Turnierbetrieb (Ansicht „Ranglisten“) und die Ansicht „Ranglisten“? Weniger ist auf Entfernung besser lesbar – empfohlen sind 2–3.</p>
        <div class="rank-pick">${RANK_OPTS.map(([k, l]) => `<label class="check rel-opt"><input type="checkbox" data-rank="${k}" ${ranksSel.includes(k) ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</div>
      </div>`;
    const opts = sec.querySelector('#modeopts');
    // Auswahl der Ranglisten bleibt beim Umschalten der Ansicht erhalten
    // Auswahl der Ranglisten und die Abfolge bleiben beim Umschalten der Ansicht erhalten
    const save = async screen => {
      const nPairs = S.matches.filter(m => m.bracket === 'W' && m.round_no === 1).length, old = S.t.screen || {};
      // wie viele Paarungen die Auslosungs-Show schon gezeigt hat (für den Hinweis beim Turnierstart)
      const revealed = Math.max(old.revealed || 0, old.mode === 'draw' ? drawTarget(old, nPairs) : 0, screen.mode === 'draw' ? drawTarget(screen, nPairs) : 0);
      try { S.t = await db.saveTournament({id: tid, screen: {...screen, ranks: ranksSel, flow, revealed}}); toast('Bildschirm umgeschaltet'); secScreen(sec); } catch (e) { toast(errText(e)); }
    };
    const flowSum = () => {
      const on = flow.filter(f => f.on);
      sec.querySelector('#flowSum').textContent = on.length ? `Ablauf: ${on.map(f => `${FLOW_OPTS[f.k].label} (${f.sec} s${FLOW_OPTS[f.k].per ? ' ' + FLOW_OPTS[f.k].per : ''})`).join(' → ')} → wieder von vorn.` : '';
    };
    flowSum();
    let flowT;
    const saveFlow = (redraw, now) => {
      flowSum(); clearTimeout(flowT);
      const go = async () => {
        try {
          const cur = S.t.screen || {mode: 'auto'};
          // altes „Turnierbetrieb 2“ wird beim ersten Anpassen zum normalen Turnierbetrieb mit dieser Abfolge
          S.t = await db.saveTournament({id: tid, screen: {...cur, mode: cur.mode === 'auto2' ? 'auto' : cur.mode, flow}});
          toast('Ablauf gespeichert'); if (redraw) secScreen(sec);
        } catch (e) { toast(errText(e)); }
      };
      if (now) go(); else flowT = setTimeout(go, 600);
    };
    sec.querySelectorAll('[data-fon]').forEach(cb => cb.onchange = () => {
      const i = +cb.dataset.fon;
      if (!cb.checked && flow.filter(f => f.on).length === 1) { cb.checked = true; return toast('Mindestens eine Ansicht auswählen'); }
      flow = flow.map((f, j) => j === i ? {...f, on: cb.checked} : f); cb.closest('.flow-row').classList.toggle('off', !cb.checked); saveFlow(false, true);
    });
    sec.querySelectorAll('[data-fsec]').forEach(inp => inp.oninput = () => {
      const v = Math.round(+inp.value);
      if (!(v >= MIN_SEC && v <= MAX_SEC)) return;
      flow = flow.map((f, j) => j === +inp.dataset.fsec ? {...f, sec: v} : f); saveFlow(false);
    });
    sec.querySelectorAll('[data-fsec]').forEach(inp => inp.onchange = () => { const v = Math.min(MAX_SEC, Math.max(MIN_SEC, Math.round(+inp.value) || 15)); inp.value = v; flow = flow.map((f, j) => j === +inp.dataset.fsec ? {...f, sec: v} : f); saveFlow(false, true); });
    const move = (i, d) => { const f = [...flow]; [f[i], f[i + d]] = [f[i + d], f[i]]; flow = f; saveFlow(true, true); };
    sec.querySelectorAll('[data-fup]').forEach(b => b.onclick = () => move(+b.dataset.fup, -1));
    sec.querySelectorAll('[data-fdn]').forEach(b => b.onclick = () => move(+b.dataset.fdn, 1));
    sec.querySelectorAll('[data-rank]').forEach(cb => cb.onchange = async () => {
      const sel = [...sec.querySelectorAll('[data-rank]:checked')].map(x => x.dataset.rank);
      if (!sel.length) { cb.checked = true; return toast('Mindestens eine Rangliste auswählen'); }
      try { S.t = await db.saveTournament({id: tid, screen: {...(S.t.screen || {mode: 'auto'}), ranks: sel}}); toast('Ranglisten gespeichert'); secScreen(sec); } catch (e) { toast(errText(e)); }
    });
    if (sc.mode === 'table') {
      opts.innerHTML = `<label>Sekunden je Rangliste (rechts)<input type="number" id="rkSec" min="5" max="120" value="${Math.max(5, +sc.rankSec || 10)}" style="max-width:120px"></label>
        <p class="small mut">Die Rangliste rechts wechselt durch alle unten unter „Ranglisten auf dem Bildschirm“ gewählten Listen (die besten 5). Die Spielzeilen und Aufrufe bleiben stehen.</p>`;
      opts.querySelector('#rkSec').onchange = e => save({mode: 'table', rankSec: Math.min(120, Math.max(5, Math.round(+e.target.value) || 10))});
    }
    if (sc.mode === 'spot') {
      opts.innerHTML = `<label>Sekunden je Spiel im Spotlight<input type="number" id="spSec" min="5" max="120" value="${Math.max(5, +sc.spotSec || 12)}" style="max-width:120px"></label>
        <p class="small mut">Hat jemand Matchdarts oder einen möglichen Checkout, bleibt das Spotlight bei diesen Spielen; sonst wechselt es reihum durch alle laufenden Spiele.</p>`;
      opts.querySelector('#spSec').onchange = e => save({mode: 'spot', spotSec: Math.min(120, Math.max(5, Math.round(+e.target.value) || 12))});
    }
    if (sc.mode === 'stage') {
      opts.innerHTML = `<label>Spiel auf der Bühne<select id="stm"><option value="">automatisch: aktuell laufendes Spiel</option>
        ${choices.map(m => `<option value="${m.id}" ${sc.match === m.id ? 'selected' : ''}>${esc(rm[m.round_id]?.name || '')}: ${esc(nm[m.entry_a])} – ${esc(nm[m.entry_b])} (${ST[m.status]})</option>`).join('')}</select></label>`;
      opts.querySelector('#stm').onchange = e => save({mode: 'stage', match: e.target.value || null});
    }
    if (sc.mode === 'draw') {
      const n = S.matches.filter(m => m.bracket === 'W' && m.round_no === 1).length, step = drawTarget(sc, n);
      opts.innerHTML = !n ? `<p class="mut">Zuerst unter „Auslosung & Baum“ auslosen und festschreiben – der Bildschirm zeigt bis dahin „Auslosung – gleich geht's los“.</p>`
        : `<div class="draw-ctl">
          <div class="draw-prog"><b id="dProg">${step} von ${n} Paarungen gezogen${sc.auto && step < n ? ' · läuft automatisch' : ''}</b>
            <div class="bar"><i style="width:${Math.round(step / n * 100)}%"></i></div></div>
          <div class="row">
            <button class="btn primary big" id="dNext" ${sc.auto || step >= n ? 'disabled' : ''}>🎯 Nächste Paarung ziehen</button>
            <button class="btn" id="dAuto">${sc.auto ? 'Automatik stoppen' : 'Automatisch ablaufen lassen'}</button>
          </div>
          <div class="row"><button class="btn ghost small" id="dAll">Alle sofort aufdecken</button><button class="btn ghost small" id="dReset">Von vorne</button></div>
          <p class="small mut">Gezeigt wird die festgeschriebene Auslosung. Jede Paarung dauert etwa 6 Sekunden: Namen rattern durch, bleiben stehen und wandern in die Übersicht. Automatisch zieht der Bildschirm alle Paarungen nacheinander. Danach auf „Turnierbetrieb“ umschalten und das Turnier starten.</p>
        </div>`;
      if (n) {
        opts.querySelector('#dNext').onclick = () => save({mode: 'draw', step: step + 1, auto: false});
        opts.querySelector('#dAuto').onclick = () => {
          const now = drawTarget(sc, n);
          save(sc.auto ? {mode: 'draw', step: now, auto: false} : {mode: 'draw', step: now, auto: true, since: Date.now()});
        };
        // Fortschritt der Automatik mitzählen
        if (sc.auto && step < n) {
          clearInterval(secScreen.timer);
          secScreen.timer = setInterval(() => {
            if (!document.body.contains(opts) || (S.t.screen || {}).mode !== 'draw') return clearInterval(secScreen.timer);
            const k = drawTarget(S.t.screen, n);
            if (k !== step) secScreen(sec);
          }, 1000);
        }
        opts.querySelector('#dAll').onclick = () => save({mode: 'draw', step: n, auto: false});
        opts.querySelector('#dReset').onclick = () => save({mode: 'draw', step: 0, auto: false});
      }
    }
    if (sc.mode === 'message') {
      const presets = ['Pause – gleich geht es weiter!', 'Finale!', 'Siegerehrung', 'Bitte alle zur Auslosung'];
      opts.innerHTML = `<label>Text<input id="mtx" value="${esc(sc.text || '')}" maxlength="80"></label>
        <div class="row">${presets.map(p => `<button class="btn ghost small" data-pre="${esc(p)}">${esc(p)}</button>`).join('')}<div class="spacer"></div><button class="btn primary" id="msave">Anzeigen</button></div>`;
      opts.querySelectorAll('[data-pre]').forEach(b => b.onclick = () => { opts.querySelector('#mtx').value = b.dataset.pre; });
      opts.querySelector('#msave').onclick = () => save({mode: 'message', text: opts.querySelector('#mtx').value.trim()});
    }
    sec.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
      const m = b.dataset.mode;
      if (m === 'message') { S.t = {...S.t, screen: {mode: 'message', text: sc.text || 'Pause – gleich geht es weiter!'}}; return save(S.t.screen); }
      save(m === 'stage' ? {mode: 'stage', match: sc.match || null} : m === 'draw' ? {mode: 'draw', step: sc.mode === 'draw' ? sc.step || 0 : 0, auto: false} : m === 'spot' ? {mode: 'spot', spotSec: sc.spotSec || 12} : m === 'table' ? {mode: 'table', rankSec: sc.rankSec || 10} : {mode: m});
    });
    sec.querySelector('#copyTv').onclick = async () => { try { await navigator.clipboard.writeText(url); toast('Link kopiert'); } catch { toast(url); } };
  }

  async function resultDialog(m) {
    const nm = names(), r = S.rounds.find(x => x.id === m.round_id);
    const sets = (m.sets_to_win ?? r.sets_to_win) || 0, legs = m.legs_to_win ?? r.legs_to_win;
    const fix = m.status === 'done';
    const res = await modal({
      title: fix ? 'Ergebnis korrigieren' : 'Ergebnis eintragen',
      body: `<p class="small mut">${esc(r.name)} · ${sets ? formatLabel({sets, legs}) : formatLabel({sets: 0, legs})}</p>
        <div class="result-grid">
          <span></span><span class="small mut">${sets ? 'Sets' : 'Legs'}</span>
          <label class="check"><input type="radio" name="w" value="a"> <b>${esc(nm[m.entry_a])}</b></label><input name="sa" type="number" min="0" max="15" value="${sets ? m.sets_a : m.legs_total_a}">
          <label class="check"><input type="radio" name="w" value="b"> <b>${esc(nm[m.entry_b])}</b></label><input name="sb" type="number" min="0" max="15" value="${sets ? m.sets_b : m.legs_total_b}">
        </div>
        <label class="check" style="margin-top:10px"><input type="checkbox" name="wo"> Kampflos (Aufgabe / nicht angetreten)</label>
        <p class="small mut">${fix ? 'Geht nur, solange die Folgespiele von Sieger und Verlierer noch nicht begonnen haben. „Nur wieder öffnen“ stellt das Spiel zurück in die Warteschlange (z. B. zum Neuspielen).'
          : 'Das Ergebnis gilt sofort; Sieger und Verlierer ziehen im Baum weiter.'}</p>`,
      buttons: fix ? [{label: 'Abbrechen', value: null}, {label: 'Nur wieder öffnen', value: 'reopen'}, {label: 'Korrigieren', value: 'ok', primary: true}]
        : [{label: 'Abbrechen', value: null}, {label: 'Speichern', value: 'ok', primary: true}],
      onMount: f => {
        if (fix && m.winner) f.w.value = m.winner === m.entry_a ? 'a' : 'b';
        const auto = () => { const a = +f.sa.value, b = +f.sb.value; const need = sets || legs; if (a >= need && a > b) f.w.value = 'a'; else if (b >= need && b > a) f.w.value = 'b'; };
        f.sa.oninput = auto; f.sb.oninput = auto;
      },
      validate: (f, value) => {
        if (value === 'reopen') return '';
        if (!f.w.value) return 'Bitte den Sieger auswählen.';
        if (f.wo.checked) return '';
        const a = +f.sa.value, b = +f.sb.value, need = sets || legs, win = f.w.value === 'a' ? a : b, lose = f.w.value === 'a' ? b : a;
        if (win !== need || lose >= need) return `Der Sieger braucht genau ${need} ${sets ? 'Sets' : 'Legs'}, der Verlierer weniger.`;
        return '';
      },
    });
    if (!res) return;
    const f = res.form, a = +f.sa.value || 0, b = +f.sb.value || 0;
    try {
      if (fix) await db.reopenMatch(m.id);
      if (res.value === 'reopen') { toast('Spiel wieder geöffnet'); await refresh(); return; }
      await db.setResult(m.id, f.w.value, sets ? a : 0, sets ? b : 0, sets ? 0 : a, sets ? 0 : b, f.wo.checked);
      toast(fix ? 'Ergebnis korrigiert' : 'Ergebnis gespeichert'); await refresh();
    } catch (e) { toast(errText(e)); }
  }

  /* ================= Notfall & Export ================= */
  function secNotfall(sec) {
    let last = null; try { last = localStorage.getItem('dart:notfall-last:' + tid); } catch { /* egal */ }
    const ago = last ? Math.round((Date.now() - Date.parse(last)) / 60000) : null;
    const nDone = S.matches.filter(m => m.status === 'done').length;
    sec.innerHTML = `
      <div class="card stack"><h2 style="margin:0">Notbetrieb (ohne Internet)</h2>
        <p>Fällt das Netz länger aus, läuft das Turnier mit dem <b>Notfallpaket</b> weiter: eine einzelne Datei, die per Doppelklick im Browser öffnet – ohne Internet. Darin: Scheiben, Warteschlange, Turnierbaum, <b>Ergebnis eintragen</b> (Spieler zählen mit eigenen Geräten oder Scorer-Apps und melden das Ergebnis) und eine <b>Hallenansicht</b> für den TV (per HDMI am Laptop).</p>
        <div class="row"><button class="btn primary" id="nfDl">Notfallpaket herunterladen</button>
          <span class="small ${ago == null || ago > 60 ? 'warn-text' : 'mut'}">${last ? `Zuletzt heruntergeladen vor ${ago < 1 ? 'weniger als 1' : ago} Min. (${new Date(last).toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'})} Uhr)` : 'Auf diesem Gerät noch nicht heruntergeladen.'}</span></div>
        <p class="small mut">Das Paket enthält den Stand <b>von jetzt</b> (${nDone} beendete Spiele). Am besten nach dem Turnierstart und dann nach jeder Runde neu herunterladen – die neueste Datei nehmen. Funktioniert auch, wenn das Netz schon weg ist (mit dem zuletzt geladenen Stand).</p></div>
      <div class="card stack"><h2 style="margin:0">Ergebnisse aus Notbetrieb übernehmen</h2>
        <p>Netz wieder da? Im Notfallpaket <b>„Ergebnisse sichern“</b> und die Datei hier hochladen. Die Ergebnisse werden der Reihe nach eingetragen, der Turnierbaum rückt weiter.</p>
        <div class="row"><label class="btn"><input type="file" id="nfFile" accept=".json,application/json" hidden>Datei wählen …</label></div>
        <div id="nfOut">${S.importSummary || ''}</div></div>
      <div class="card stack"><h2 style="margin:0">Export</h2>
        <p>Excel-Datei mit allen Startplätzen, Spielen und Ergebnissen, Ranglisten und Statistik je Startplatz – z. B. fürs Archiv oder eine „Hall of Fame“.</p>
        <div class="row"><button class="btn" id="xlsx">Excel herunterladen</button></div></div>`;
    sec.querySelector('#nfDl').onclick = async () => {
      try { await load(); } catch { /* offline: zuletzt geladener Stand */ }
      downloadPackage(S); toast('Notfallpaket gespeichert (Downloads)'); secNotfall(sec);
    };
    sec.querySelector('#nfFile').onchange = e => importNotfall(e.target.files[0], sec.querySelector('#nfOut'));
    sec.querySelector('#xlsx').onclick = async () => {
      const b = sec.querySelector('#xlsx'); b.disabled = true; b.textContent = 'Wird erstellt …';
      try { const {exportXlsx} = await import('../export-xlsx.js'); await exportXlsx(db, tid); toast('Excel-Datei gespeichert'); }
      catch (err) { toast('Export fehlgeschlagen: ' + errText(err)); }
      b.disabled = false; b.textContent = 'Excel herunterladen';
    };
  }

  /** Ergebnisse aus dem Notbetrieb nacheinander eintragen; Abweichungen werden gesammelt angezeigt */
  async function importNotfall(file, out) {
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); } catch { return toast('Die Datei ist keine Ergebnis-Datei aus dem Notbetrieb.'); }
    if (data.type !== 'dart-notfall-ergebnisse') return toast('Die Datei ist keine Ergebnis-Datei aus dem Notbetrieb.');
    if (data.tournament_id !== tid) return toast(`Die Datei gehört zu einem anderen Turnier (${data.name || data.code}).`);
    const res = [...(data.results || [])].sort((a, b) => a.at.localeCompare(b.at));
    if (!res.length) return toast('In der Datei sind keine Ergebnisse.');
    if (!await confirmDialog('Ergebnisse übernehmen', `${res.length} Ergebnis${res.length === 1 ? '' : 'se'} aus dem Notbetrieb (gesichert ${new Date(data.exportedAt).toLocaleString('de-DE')}) jetzt eintragen?`, 'Übernehmen')) return;
    const nm = id => (S.entries.find(e => e.id === id) || {}).name || '?';
    const done = [], same = [], issues = [];
    out.innerHTML = '<p class="mut">Wird eingetragen …</p>';
    for (const r of res) {
      let ms; try { ms = await db.listMatches(tid); } catch (e) { issues.push({r, why: 'Keine Verbindung – bitte später erneut hochladen (bereits Eingetragenes wird übersprungen).'}); break; }
      const m = ms.find(x => x.key === r.key);
      const wid = r.winner_side === 'a' ? r.entry_a : r.entry_b;
      const txt = `${matchLabel(r.key)}: ${nm(r.entry_a)} – ${nm(r.entry_b)}`;
      if (!m) { issues.push({r, txt, why: 'Spiel gibt es in der App nicht.'}); continue; }
      if (['done', 'bye', 'skipped'].includes(m.status)) {
        if (m.winner === wid) same.push(txt); else issues.push({r, txt, why: `In der App schon anders beendet (Sieger: ${nm(m.winner)}). Notbetrieb meldet: ${nm(wid)}.`});
        continue;
      }
      if (m.entry_a !== r.entry_a || m.entry_b !== r.entry_b || !['ready', 'queued', 'live'].includes(m.status)) {
        issues.push({r, txt, why: 'Paarung passt nicht zum Stand der App (ein Vorgängerspiel ging anders aus).'}); continue;
      }
      try {
        await db.setResult(m.id, r.winner_side, r.sets_a, r.sets_b, r.legs_a, r.legs_b, r.walkover);
        done.push(txt + (m.status === 'live' ? ' (lief noch am Counter – mit Notbetrieb-Ergebnis abgeschlossen)' : ''));
      } catch (e) { issues.push({r, txt, why: errText(e)}); }
    }
    S.importSummary = `<div class="stack">
      <p><b>${done.length}</b> übernommen · <b>${same.length}</b> waren schon eingetragen · <b class="${issues.length ? 'warn-text' : ''}">${issues.length}</b> mit Abweichung</p>
      ${done.length ? `<details><summary>Übernommen</summary><ul>${done.map(t => `<li>${esc(t)}</li>`).join('')}</ul></details>` : ''}
      ${issues.length ? `<div class="card" style="border-color:var(--warn)"><b>Bitte prüfen</b><ul>${issues.map(i => `<li>${esc(i.txt || '')} – ${esc(i.why)}</li>`).join('')}</ul>
        <p class="small mut">Diese Ergebnisse wurden nicht eingetragen. <b>So löst du das:</b> Stimmt das Ergebnis aus dem Notbetrieb, das betroffene Spiel im Spielbetrieb unter „Zuletzt beendet“ korrigieren und die Datei <b>noch einmal hochladen</b> – Eingetragenes wird übersprungen, der Rest folgt. Stimmt das Ergebnis in der App, die Folgespiele im Spielbetrieb von Hand eintragen.</p></div>` : ''}</div>`;
    await refresh().catch(() => {});   // zeigt S.importSummary im neu gezeichneten Reiter
  }

  let timer = null;
  const refresh = async () => { await load(); keepTheme(S.t.theme); draw(); };
  const unsub = db.subscribeTournament(tid, () => { clearTimeout(timer); timer = setTimeout(() => { if (!document.querySelector('.modal-back')) refresh(); }, 400); });
  // Verbindung wieder da (Hinweis kommt aus admin.js) → neu laden
  const back = () => { if (!document.querySelector('.modal-back')) refresh().catch(() => {}); };
  addEventListener('dart:reconnected', back);
  ctx.setCleanup(() => { clearTimeout(timer); unsub && unsub(); removeEventListener('dart:reconnected', back); applyTheme({}); setLogo(null); main.removeEventListener('click', onSumClick); });

  draw();
}

/** Turnier-ID lesbar: K7P4XM → K7P-4XM */
export const fmtCode = c => c ? String(c).replace(/^(.{3})(.{3})$/, '$1-$2') : '';

/* ---------- Druckansicht der QR-Codes ---------- */
async function printQr(S, counterUrl, liveUrl) {
  const w = window.open('', '_blank');
  if (!w) { toast('Bitte Pop-ups für diese Seite erlauben.'); return; }
  w.document.write('<p style="font-family:sans-serif">QR-Codes werden erzeugt …</p>');
  const pages = [];
  for (const b of S.boards.filter(x => x.active && x.token)) {
    pages.push(`<section><h1>Scheibe ${b.number}</h1>${b.name ? `<h2>${esc(b.name)}</h2>` : ''}<div class="q">${await qrSvg(counterUrl(b), 10)}</div>
      <p class="big">Zum Mitzählen scannen</p><p>${esc(S.t.name)} · Counter für Scheibe ${b.number}<br>Nur an dieser Scheibe verwenden.</p></section>`);
  }
  pages.push(`<section><h1>Live dabei sein</h1><div class="q">${await qrSvg(liveUrl, 10)}</div>
    <p class="big">Spielstände, Turnierbaum & Statistik</p><p>${esc(S.t.name)} · Turnier-ID ${esc(fmtCode(S.t.code))}</p></section>`);
  w.document.open();
  w.document.write(`<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>QR-Codes – ${esc(S.t.name)}</title><style>
    body{font-family:system-ui,sans-serif;margin:0;color:#111}
    section{page-break-after:always;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:20px;box-sizing:border-box}
    h1{font-size:64px;margin:0 0 8px}h2{font-size:28px;margin:0 0 12px;font-weight:500}
    .q{width:70vmin;max-width:520px}.q svg{width:100%;height:auto}
    .big{font-size:28px;font-weight:700;margin:16px 0 4px}p{font-size:18px;margin:4px 0}
    @media print{section{height:auto;min-height:95vh}}
  </style></head><body>${pages.join('')}<script>setTimeout(()=>print(),400)<\/script></body></html>`);
  w.document.close();
}
