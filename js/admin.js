/* =========================================================================
   Turnierleitung
   Zugang: Gesamt-Admin (Benutzername + Passwort) oder Turnierleitung per
   Turnier-Passwort (ohne Konto, gilt nur für freigeschaltete Turniere).
   Ansichten (über die Adresse #/…):
     #/turniere                 Turnierliste (Admins: alle, sonst freigeschaltete)
     #/turnier/<id>/<bereich>   einstellungen | startplaetze | scheiben | baum | spielbetrieb
     #/spieler[/<id>]           Spielerdatenbank / Statistik eines Spielers (nur Admins)
     #/admins                   Admin-Zugänge, Vereins-Code (nur Admins)
   ========================================================================= */
import {isConfigured, api, errText} from './db.js';
import {esc, toast, modal, confirmDialog, fmtDate} from './ui/common.js';
import {renderPlayers} from './admin/players.js';
import {renderPlayerStats} from './admin/player-stats.js';
import {renderTournament} from './admin/tournament.js';
import {STATUS_LABEL, FORMAT_LABEL} from './admin/labels.js';
import {setupHelp} from './ui/help.js';
import {watchConnection} from './ui/connection.js';
api().then(db => watchConnection({
  ping: () => db.ping(),
  onBack: () => dispatchEvent(new Event('dart:reconnected')),
  hint: () => { const m = location.hash.match(/^#\/turnier\/([^/]+)/); return m ? `Dauert es länger? <a href="#/turnier/${m[1]}/notfall">Notbetrieb starten</a>` : ''; },
})).catch(() => {});
setupHelp({context: () => {
  const seg = document.querySelector('.seg [data-mode].on');           // Anmeldeseite
  if (seg) return {open: 'oeffnen', new: 'neu', admin: 'zugang'}[seg.dataset.mode];
  const p = (location.hash.replace(/^#\/?/, '') || 'turniere').split('/');
  if (p[0] === 'turnier') return p[2] || 'einstellungen';
  if (p[0] === 'neu') return 'neu';
  return {spieler: 'spieler', admins: 'admins'}[p[0]] || 'start';
}});

const app = document.getElementById('app');
let db, me = null;     // me = {user, admin, anonymous, tournaments}

async function start() {
  if (!isConfigured()) {
    app.innerHTML = `<div class="center"><div class="card stack" style="max-width:480px"><h2>Noch nicht eingerichtet</h2>
      <p class="mut">In <code>js/config.js</code> fehlen Supabase-Adresse und Schlüssel. Siehe README.</p></div></div>`;
    return;
  }
  db = await api();
  try { me = await db.session(); } catch { me = null; }
  window.addEventListener('hashchange', route);
  if (!me || (!me.admin && !me.tournaments.length)) return renderLogin();
  route();
}

async function refreshMe() { me = await db.session(); }

/* ---------------- Startbildschirm: Turnier öffnen / anlegen / Admin ---------------- */
async function renderLogin(mode = 'open', error = '') {
  const tabs = [['open', 'Turnier öffnen'], ['new', 'Neues Turnier'], ['admin', 'Admin']];
  app.innerHTML = `<div class="center"><div class="card stack" style="max-width:440px;width:100%">
    <div class="row"><div class="logo"></div><h1 style="margin:0">Turnierleitung</h1></div>
    <nav class="seg">${tabs.map(([k, l]) => `<button type="button" class="${k === mode ? 'on' : ''}" data-mode="${k}">${l}</button>`).join('')}</nav>
    ${mode === 'open' ? `<form id="f" class="stack">
        <label>Turnier-ID<input name="t" required autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="z. B. K7P4XM" class="code-in"></label>
        <label>Turnier-Passwort<input name="p" type="password" autocomplete="current-password" required></label>
        <div class="err">${esc(error)}</div>
        <button class="btn primary">Öffnen</button>
        <p class="small mut">Turnier-ID und Passwort bekommst du von der Turnierleitung. Danach bleibt das Turnier auf diesem Gerät freigeschaltet.</p>
      </form>` : mode === 'new' ? `<form id="f" class="stack">
        <label>Vereins-Code<input name="code" autocomplete="off" required placeholder="vom Admin erhalten"></label>
        <label>Name des Turniers<input name="name" required value="Dartturnier ${new Date().getFullYear()}"></label>
        <div class="form2"><label>Datum<input name="date" type="date"></label>
          <label>Modus<select name="format"><option value="double_ko">Doppel-K.O.</option><option value="ko">K.O.</option></select></label></div>
        <label>Turnier-Passwort (für dich und deine Helfer)<input name="p" type="password" autocomplete="new-password" minlength="6" required></label>
        <label>Passwort wiederholen<input name="p2" type="password" autocomplete="new-password" required></label>
        <div class="err">${esc(error)}</div>
        <button class="btn primary">Turnier anlegen</button>
      </form>` : `<form id="f" class="stack">
        <label>Benutzername<input name="u" autocomplete="username" autocapitalize="none" required></label>
        <label>Passwort<input name="p" type="password" autocomplete="current-password" required></label>
        <div class="err">${esc(error)}</div>
        <button class="btn primary">Als Admin anmelden</button>
        <p class="small mut">Nur für Gesamt-Admins (alle Turniere, Spielerdatenbank, Zugänge).</p>
      </form>`}
    ${me && me.tournaments.length ? `<a class="small" href="#/turniere">← zurück zu meinen Turnieren</a>` : ''}
  </div></div>`;
  app.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => renderLogin(b.dataset.mode));
  const f = document.getElementById('f');
  f.querySelector('input').focus();
  f.onsubmit = async e => {
    e.preventDefault();
    const btn = f.querySelector('button'); btn.disabled = true;
    try {
      if (mode === 'admin') {
        me = await db.login(f.u.value, f.p.value);
        location.hash = '#/turniere'; route();
      } else if (mode === 'open') {
        const id = await db.unlockByCode(f.t.value, f.p.value);
        await refreshMe(); location.hash = `#/turnier/${id}`; route();
      } else {
        if (f.p.value !== f.p2.value) throw new Error('Die Passwörter stimmen nicht überein.');
        const id = await db.createTournament({code: f.code.value, name: f.name.value.trim(), date: f.date.value, format: f.format.value, password: f.p.value});
        await refreshMe(); location.hash = `#/turnier/${id}/einstellungen`; route();
      }
    } catch (err) { renderLogin(mode, errText(err)); }
  };
}

let cleanup = null;
function shell(active) {
  if (cleanup) { cleanup(); cleanup = null; }
  const admin = !!me.admin;
  app.innerHTML = `<header class="topbar">
      <a class="row brandlink" href="#/turniere"><div class="logo sm"></div><b>Turnierleitung</b></a>
      <nav class="row">
        <a class="tab ${active === 'turniere' ? 'on' : ''}" href="#/turniere">${admin ? 'Turniere' : 'Meine Turniere'}</a>
        ${admin ? `<a class="tab ${active === 'spieler' ? 'on' : ''}" href="#/spieler">Spieler</a>
        <a class="tab ${active === 'admins' ? 'on' : ''}" href="#/admins">Admins</a>` : ''}
      </nav>
      <div class="spacer"></div>
      <span class="mut small hide-sm">${admin ? esc(me.admin.display_name || me.admin.username) : 'per Turnier-Passwort'}</span>
      <button class="btn ghost small" id="out">Abmelden</button>
    </header>
    <main class="wrap" id="main"></main>`;
  document.getElementById('out').onclick = async () => {
    if (!admin && !await confirmDialog('Abmelden', 'Die Freischaltung deiner Turniere auf diesem Gerät wird entfernt. Zum Weitermachen brauchst du danach wieder das Turnier-Passwort.', 'Abmelden')) return;
    await db.logout(); me = null; location.hash = ''; renderLogin();
  };
  return document.getElementById('main');
}

async function route() {
  const parts = (location.hash.replace(/^#\/?/, '') || 'turniere').split('/');
  if (parts[0] === 'neu') return renderLogin(parts[1] === 'turnier' ? 'new' : 'open');
  if (!me || (!me.admin && !me.tournaments.length)) return renderLogin();
  const ctx = {db, me, refreshMe, setCleanup: fn => { cleanup = fn; }};
  try {
    if (parts[0] === 'spieler' && parts[1] && me.admin) return await renderPlayerStats(shell('spieler'), ctx, parts[1]);
    if (parts[0] === 'spieler' && me.admin) return await renderPlayers(shell('spieler'), ctx);
    if (parts[0] === 'admins' && me.admin) return renderAdmins(shell('admins'));
    if (parts[0] === 'turnier' && parts[1]) {
      if (!me.admin && !me.tournaments.includes(parts[1])) return renderLogin('open', 'Dieses Turnier ist auf diesem Gerät nicht (mehr) freigeschaltet.');
      return renderTournament(shell('turniere'), ctx, parts[1], parts[2] || 'startplaetze');
    }
    return renderTournamentList(shell('turniere'));
  } catch (e) {
    toast(errText(e));
  }
}

/* ---------------- Turnierliste ---------------- */
async function renderTournamentList(main) {
  main.innerHTML = `<div class="card mut">Turniere werden geladen …</div>`;
  let list = await db.listTournaments();
  if (!me.admin) list = list.filter(t => me.tournaments.includes(t.id));
  main.innerHTML = `<div class="row" style="margin-bottom:16px"><h1 style="margin:0">${me.admin ? 'Turniere' : 'Meine Turniere'}</h1><div class="spacer"></div>
      ${me.admin ? '' : `<a class="btn" href="#/neu/oeffnen">Weiteres Turnier öffnen</a>`}
      <button class="btn primary" id="new">+ Neues Turnier</button></div>
    ${list.length ? `<div class="grid">${list.map(t => `
      <a class="card tcard" href="#/turnier/${t.id}">
        <div class="row"><b>${esc(t.name)}</b><div class="spacer"></div><span class="badge st-${t.status}">${STATUS_LABEL[t.status]}</span></div>
        <div class="mut small">${fmtDate(t.event_date) || 'ohne Datum'} · ${FORMAT_LABEL[t.format]} · ${t.start_score}</div>
      </a>`).join('')}</div>`
      : `<div class="card stack"><p>Noch kein Turnier angelegt.</p></div>`}`;
  document.getElementById('new').onclick = async () => {
    if (!me.admin) { location.hash = '#/neu/turnier'; return; }
    const r = await modal({
      title: 'Neues Turnier',
      body: `<div class="form2">
        <label class="full">Name<input name="name" required value="Vereins-Dartturnier ${new Date().getFullYear()}"></label>
        <label>Datum<input name="date" type="date"></label>
        <label>Modus<select name="format"><option value="double_ko">Doppel-K.O.</option><option value="ko">K.O.</option></select></label>
        <label class="full">Turnier-Passwort (für die Turnierleitung, mind. 6 Zeichen)<input name="pw" type="text" autocomplete="off" minlength="6" required></label>
      </div><p class="small mut">Mit dem Turnier-Passwort können Helfer ohne eigenes Konto dieses Turnier verwalten.</p>`,
      buttons: [{label: 'Abbrechen', value: null}, {label: 'Anlegen', value: 'ok', primary: true}],
      validate: f => !f.name.value.trim() ? 'Bitte einen Namen eingeben.' : f.pw.value.length < 6 ? 'Das Passwort braucht mindestens 6 Zeichen.' : '',
    });
    if (!r) return;
    try {
      const id = await db.createTournament({name: r.form.name.value.trim(), date: r.form.date.value, format: r.form.format.value, password: r.form.pw.value});
      location.hash = `#/turnier/${id}/einstellungen`;
    } catch (e) { toast(errText(e)); }
  };
}

/* ---------------- Admins & Vereins-Code ---------------- */
async function renderAdmins(main) {
  main.innerHTML = `<div class="card mut">Admins werden geladen …</div>`;
  let list, codeSet = false;
  try { [list, codeSet] = await Promise.all([db.adminUsers('list').then(r => r.admins), db.createCodeSet()]); }
  catch (e) { main.innerHTML = `<div class="card err">${esc(errText(e))}</div>`; return; }
  main.innerHTML = `<h1>Admins & Zugänge</h1>
    <form class="card stack" id="cf">
      <h2>Vereins-Code für neue Turniere</h2>
      <p class="small mut">Wer diesen Code kennt, kann ohne Konto ein eigenes Turnier anlegen und verwaltet dann nur dieses.
        Status: ${codeSet ? '<b class="ok-t">festgelegt</b>' : '<b class="bad-t">noch nicht festgelegt</b> – ohne Code können nur Admins Turniere anlegen'}.</p>
      <div class="row"><input name="code" placeholder="neuer Vereins-Code (mind. 4 Zeichen)" autocomplete="off" style="flex:1;min-width:200px">
        <button class="btn">${codeSet ? 'Code ändern' : 'Code festlegen'}</button></div>
      <p class="small mut">Der Code wird verschlüsselt gespeichert und kann nicht wieder angezeigt werden – notiere ihn dir.</p>
    </form>
    <div class="card stack" style="margin-top:16px"><h2>Gesamt-Admins</h2>
      <table><thead><tr><th>Benutzername</th><th>Name</th><th>Status</th><th></th></tr></thead><tbody>
      ${list.map(a => `<tr>
        <td><b>${esc(a.username)}</b></td><td>${esc(a.display_name || '')}</td>
        <td>${a.active ? '<span class="badge ok">aktiv</span>' : '<span class="badge bad">gesperrt</span>'}</td>
        <td class="act"><div class="row" style="justify-content:flex-end">
          <button class="btn ghost small" data-pw="${a.user_id}" data-name="${esc(a.username)}">Passwort setzen</button>
          ${a.user_id === me.admin.user_id ? '' : `<button class="btn ghost small ${a.active ? 'danger' : ''}" data-act="${a.user_id}" data-on="${a.active ? 0 : 1}">${a.active ? 'Sperren' : 'Entsperren'}</button>`}
        </div></td></tr>`).join('')}
      </tbody></table>
    </div>
    <form class="card stack" id="nf" style="margin-top:16px">
      <h2>Neuen Admin anlegen</h2>
      <div class="form3">
        <label>Benutzername<input name="u" required autocapitalize="none" placeholder="z. B. markus"></label>
        <label>Anzeigename<input name="n" placeholder="z. B. Markus B."></label>
        <label>Startpasswort<input name="p" required minlength="8" autocomplete="new-password"></label>
      </div>
      <div class="err" id="nerr"></div>
      <div><button class="btn primary">Anlegen</button></div>
      <p class="small mut">Admins sehen alle Turniere und die komplette Spielerdatenbank. Für einzelne Turniere reicht das Turnier-Passwort.</p>
    </form>`;
  const cf = document.getElementById('cf');
  cf.onsubmit = async e => {
    e.preventDefault();
    try { await db.setCreateCode(cf.code.value); toast('Vereins-Code gespeichert'); renderAdmins(main); } catch (err) { toast(errText(err)); }
  };
  const nf = document.getElementById('nf');
  nf.onsubmit = async e => {
    e.preventDefault();
    try {
      await db.adminUsers('create', {username: nf.u.value.trim().toLowerCase(), display_name: nf.n.value, password: nf.p.value});
      toast('Admin angelegt'); renderAdmins(main);
    } catch (err) { document.getElementById('nerr').textContent = errText(err); }
  };
  main.querySelectorAll('[data-pw]').forEach(b => b.onclick = async () => {
    const r = await modal({title: `Passwort für ${b.dataset.name}`, body: `<label>Neues Passwort (mind. 8 Zeichen)<input name="pw" type="text" autocomplete="new-password"></label>`,
      validate: f => f.pw.value.length >= 8 ? '' : 'Mindestens 8 Zeichen.'});
    if (!r) return;
    try { await db.adminUsers('reset_password', {user_id: b.dataset.pw, password: r.form.pw.value}); toast('Passwort geändert'); }
    catch (err) { toast(errText(err)); }
  });
  main.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
    if (b.dataset.on === '0' && !await confirmDialog('Admin sperren', 'Der Zugang wird sofort gesperrt.', 'Sperren', true)) return;
    try { await db.adminUsers('set_active', {user_id: b.dataset.act, active: b.dataset.on === '1'}); renderAdmins(main); }
    catch (err) { toast(errText(err)); }
  });
}

start();
