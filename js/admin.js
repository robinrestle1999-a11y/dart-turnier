/* =========================================================================
   Turnierleitung – Anmeldung und Admin-Verwaltung.
   Turniere, Teilnehmer, Scheiben folgen als nächste Ausbaustufe.
   ========================================================================= */
import {isConfigured, login, logout, currentAdmin, adminUsers, errText} from './db.js';

const app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
function toast(msg) { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2600); }

let me = null, tab = 'tournaments';

async function start() {
  if (!isConfigured()) {
    app.innerHTML = `<div class="center"><div class="card stack" style="max-width:480px"><h2>Noch nicht eingerichtet</h2>
      <p class="mut">In <code>js/config.js</code> fehlen Supabase-Adresse und Schlüssel. Siehe README, Schritt 3.</p></div></div>`;
    return;
  }
  try { me = await currentAdmin(); } catch { me = null; }
  me ? renderShell() : renderLogin();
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
    const btn = f.querySelector('button'); btn.disabled = true;
    try { me = await login(f.u.value, f.p.value); renderShell(); }
    catch (err) { renderLogin(errText(err)); }
  };
}

function renderShell() {
  app.innerHTML = `<header class="wrap row" style="padding-bottom:0">
      <div class="logo"></div><h1 style="margin:0">Turnierleitung</h1><div class="spacer"></div>
      <span class="mut small">Angemeldet: <b>${esc(me.display_name || me.username)}</b></span>
      <button class="btn ghost" id="out">Abmelden</button>
    </header>
    <nav class="wrap row" style="padding-top:12px;padding-bottom:0">
      <button class="btn ${tab === 'tournaments' ? 'primary' : ''}" data-tab="tournaments">Turniere</button>
      <button class="btn ${tab === 'admins' ? 'primary' : ''}" data-tab="admins">Admins</button>
    </nav>
    <main class="wrap" id="main"></main>`;
  document.getElementById('out').onclick = async () => { await logout(); me = null; renderLogin(); };
  app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; renderShell(); });
  tab === 'admins' ? renderAdmins() : renderTournaments();
}

function renderTournaments() {
  document.getElementById('main').innerHTML = `<div class="card stack"><h2>Turniere</h2>
    <p class="mut">Turniere, Teilnehmer, Scheiben und Auslosung kommen in der nächsten Ausbaustufe.</p></div>`;
}

async function renderAdmins() {
  const main = document.getElementById('main');
  main.innerHTML = `<div class="card mut">Admins werden geladen …</div>`;
  let list;
  try { list = (await adminUsers('list')).admins; }
  catch (e) { main.innerHTML = `<div class="card err">${esc(errText(e))}</div>`; return; }
  main.innerHTML = `<div class="card stack">
      <h2>Admins</h2>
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
      <div class="row">
        <label style="flex:1">Benutzername<input name="u" required pattern="[a-z0-9._\\-]{2,32}" autocapitalize="none" placeholder="z. B. markus"></label>
        <label style="flex:1">Anzeigename<input name="n" placeholder="z. B. Markus B."></label>
        <label style="flex:1">Startpasswort<input name="p" required minlength="8" autocomplete="new-password"></label>
      </div>
      <div class="err" id="nerr"></div>
      <div><button class="btn primary">Anlegen</button></div>
      <p class="small mut">Benutzername und Startpasswort persönlich weitergeben. Es wird keine Mail verschickt.</p>
    </form>`;
  const nf = document.getElementById('nf');
  nf.onsubmit = async e => {
    e.preventDefault();
    try {
      await adminUsers('create', {username: nf.u.value.trim().toLowerCase(), display_name: nf.n.value, password: nf.p.value});
      toast('Admin angelegt'); renderAdmins();
    } catch (err) { document.getElementById('nerr').textContent = errText(err); }
  };
  main.querySelectorAll('[data-pw]').forEach(b => b.onclick = async () => {
    const pw = prompt(`Neues Passwort für ${b.dataset.name} (mind. 8 Zeichen):`);
    if (!pw) return;
    try { await adminUsers('reset_password', {user_id: b.dataset.pw, password: pw}); toast('Passwort geändert'); }
    catch (err) { toast(errText(err)); }
  });
  main.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
    try { await adminUsers('set_active', {user_id: b.dataset.act, active: b.dataset.on === '1'}); renderAdmins(); }
    catch (err) { toast(errText(err)); }
  });
}

start();
