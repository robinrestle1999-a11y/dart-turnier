/* =========================================================================
   Turnierleitung
   Ansichten (über die Adresse #/…):
     #/turniere                 Turnierliste
     #/turnier/<id>/<bereich>   ein Turnier: einstellungen | startplaetze | scheiben | baum | spielbetrieb
     #/spieler                  Spielerverwaltung (turnierübergreifend)
     #/admins                   Admin-Zugänge
   ========================================================================= */
import {isConfigured, api, errText} from './db.js';
import {esc, toast, modal, confirmDialog, fmtDate} from './ui/common.js';
import {renderPlayers} from './admin/players.js';
import {renderTournament} from './admin/tournament.js';
import {STATUS_LABEL, FORMAT_LABEL} from './admin/labels.js';

const app = document.getElementById('app');
let db, me = null;

async function start() {
  if (!isConfigured()) {
    app.innerHTML = `<div class="center"><div class="card stack" style="max-width:480px"><h2>Noch nicht eingerichtet</h2>
      <p class="mut">In <code>js/config.js</code> fehlen Supabase-Adresse und Schlüssel. Siehe README.</p></div></div>`;
    return;
  }
  db = await api();
  try { me = await db.currentAdmin(); } catch { me = null; }
  if (!me) return renderLogin();
  window.addEventListener('hashchange', route);
  route();
}

function renderLogin(error = '') {
  app.innerHTML = `<div class="center"><form class="card stack" id="f" style="max-width:380px;width:100%">
    <div class="row"><div class="logo"></div><h1 style="margin:0">Turnierleitung</h1></div>
    <label>Benutzername<input name="u" autocomplete="username" autocapitalize="none" required></label>
    <label>Passwort<input name="p" type="password" autocomplete="current-password" required></label>
    <div class="err">${esc(error)}</div>
    <button class="btn primary" type="submit">Anmelden</button>
    <p class="small mut">Zugänge vergibt ein bestehender Admin. Passwort vergessen? Bitte einen anderen Admin, es zurückzusetzen.</p>
  </form></div>`;
  const f = document.getElementById('f');
  f.u.focus();
  f.onsubmit = async e => {
    e.preventDefault();
    f.querySelector('button').disabled = true;
    try { me = await db.login(f.u.value, f.p.value); window.addEventListener('hashchange', route); route(); }
    catch (err) { renderLogin(errText(err)); }
  };
}

let cleanup = null;
function shell(active) {
  if (cleanup) { cleanup(); cleanup = null; }
  app.innerHTML = `<header class="topbar">
      <a class="row brandlink" href="#/turniere"><div class="logo sm"></div><b>Turnierleitung</b></a>
      <nav class="row">
        <a class="tab ${active === 'turniere' ? 'on' : ''}" href="#/turniere">Turniere</a>
        <a class="tab ${active === 'spieler' ? 'on' : ''}" href="#/spieler">Spieler</a>
        <a class="tab ${active === 'admins' ? 'on' : ''}" href="#/admins">Admins</a>
      </nav>
      <div class="spacer"></div>
      <span class="mut small hide-sm">${esc(me.display_name || me.username)}</span>
      <button class="btn ghost small" id="out">Abmelden</button>
    </header>
    <main class="wrap" id="main"></main>`;
  document.getElementById('out').onclick = async () => { await db.logout(); me = null; location.hash = ''; renderLogin(); };
  return document.getElementById('main');
}

async function route() {
  const parts = (location.hash.replace(/^#\/?/, '') || 'turniere').split('/');
  const ctx = {db, me, setCleanup: fn => { cleanup = fn; }};
  try {
    if (parts[0] === 'spieler') return renderPlayers(shell('spieler'), ctx);
    if (parts[0] === 'admins') return renderAdmins(shell('admins'));
    if (parts[0] === 'turnier' && parts[1]) return renderTournament(shell('turniere'), ctx, parts[1], parts[2] || 'startplaetze');
    return renderTournamentList(shell('turniere'));
  } catch (e) {
    toast(errText(e));
  }
}

/* ---------------- Turnierliste ---------------- */

async function renderTournamentList(main) {
  main.innerHTML = `<div class="card mut">Turniere werden geladen …</div>`;
  const list = await db.listTournaments();
  main.innerHTML = `<div class="row" style="margin-bottom:16px"><h1 style="margin:0">Turniere</h1><div class="spacer"></div>
      <button class="btn primary" id="new">+ Neues Turnier</button></div>
    ${list.length ? `<div class="grid">${list.map(t => `
      <a class="card tcard" href="#/turnier/${t.id}">
        <div class="row"><b>${esc(t.name)}</b><div class="spacer"></div><span class="badge st-${t.status}">${STATUS_LABEL[t.status]}</span></div>
        <div class="mut small">${fmtDate(t.event_date) || 'ohne Datum'} · ${FORMAT_LABEL[t.format]} · ${t.start_score}</div>
      </a>`).join('')}</div>`
      : `<div class="card stack"><p>Noch kein Turnier angelegt.</p><p class="mut small">Lege zuerst die Spieler unter „Spieler“ an – oder direkt beim Erfassen der Startplätze.</p></div>`}`;
  document.getElementById('new').onclick = async () => {
    const r = await modal({
      title: 'Neues Turnier',
      body: `<div class="form2">
        <label class="full">Name<input name="name" required value="Vereins-Dartturnier ${new Date().getFullYear()}"></label>
        <label>Datum<input name="date" type="date" value="${new Date().getFullYear()}-12-28"></label>
        <label>Modus<select name="format"><option value="double_ko">Doppel-K.O.</option><option value="ko">K.O.</option></select></label>
      </div><p class="small mut">Alle weiteren Einstellungen (501, Double-Out, Grand Final …) findest du danach unter „Einstellungen“.</p>`,
      buttons: [{label: 'Abbrechen', value: null}, {label: 'Anlegen', value: 'ok', primary: true}],
      validate: f => f.name.value.trim() ? '' : 'Bitte einen Namen eingeben.',
    });
    if (!r) return;
    try {
      const t = await db.saveTournament({name: r.form.name.value.trim(), event_date: r.form.date.value || null, format: r.form.format.value});
      location.hash = `#/turnier/${t.id}/einstellungen`;
    } catch (e) { toast(errText(e)); }
  };
}

/* ---------------- Admins ---------------- */
async function renderAdmins(main) {
  main.innerHTML = `<div class="card mut">Admins werden geladen …</div>`;
  let list;
  try { list = (await db.adminUsers('list')).admins; }
  catch (e) { main.innerHTML = `<div class="card err">${esc(errText(e))}</div>`; return; }
  main.innerHTML = `<h1>Admins</h1><div class="card stack">
      <table><thead><tr><th>Benutzername</th><th>Name</th><th>Status</th><th></th></tr></thead><tbody>
      ${list.map(a => `<tr>
        <td><b>${esc(a.username)}</b></td><td>${esc(a.display_name || '')}</td>
        <td>${a.active ? '<span class="badge ok">aktiv</span>' : '<span class="badge bad">gesperrt</span>'}</td>
        <td class="row" style="justify-content:flex-end">
          <button class="btn ghost small" data-pw="${a.user_id}" data-name="${esc(a.username)}">Passwort setzen</button>
          ${a.user_id === me.user_id ? '' : `<button class="btn ghost small ${a.active ? 'danger' : ''}" data-act="${a.user_id}" data-on="${a.active ? 0 : 1}">${a.active ? 'Sperren' : 'Entsperren'}</button>`}
        </td></tr>`).join('')}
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
      <p class="small mut">Benutzername und Startpasswort persönlich weitergeben. Es wird keine Mail verschickt.</p>
    </form>`;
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
