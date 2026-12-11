/* =========================================================================
   Datenzugriff – alle Aufrufe an Supabase laufen über dieses Modul.
   ========================================================================= */
import {SUPABASE_URL, SUPABASE_ANON_KEY, ADMIN_EMAIL_DOMAIN} from './config.js';

const SB_ESM = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
let client = null;

export const isConfigured = () => !SUPABASE_URL.includes('DEIN-PROJEKT') && !SUPABASE_ANON_KEY.includes('DEIN-');

export async function sb() {
  if (client) return client;
  const {createClient} = await import(SB_ESM);
  client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {auth: {persistSession: true}});
  return client;
}

export function errText(e) {
  const m = (e && (e.message || e.error_description || e.error)) || String(e);
  if (/Invalid login credentials/i.test(m)) return 'Benutzername oder Passwort falsch.';
  if (/row-level security|permission denied/i.test(m)) return 'Keine Berechtigung für diese Aktion.';
  if (/JWT expired|invalid JWT/i.test(m)) return 'Anmeldung abgelaufen – bitte neu anmelden.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Keine Verbindung zum Server.';
  return m;
}
const check = ({data, error}) => { if (error) throw new Error(errText(error)); return data; };

/* ---------- Anmeldung (Admins) ---------- */
export const usernameToEmail = u => `${String(u).trim().toLowerCase()}@${ADMIN_EMAIL_DOMAIN}`;

export async function login(username, password) {
  const c = await sb();
  check(await c.auth.signInWithPassword({email: usernameToEmail(username), password}));
  const admin = await currentAdmin();
  if (!admin) { await c.auth.signOut(); throw new Error('Dieser Zugang ist kein (aktiver) Admin.'); }
  return admin;
}

export async function logout() { await (await sb()).auth.signOut(); }

export async function currentAdmin() {
  const c = await sb();
  const {data} = await c.auth.getSession();
  if (!data.session) return null;
  const {data: row} = await c.from('admins').select('user_id, username, display_name, active').eq('user_id', data.session.user.id).maybeSingle();
  return row && row.active ? row : null;
}

/** Admin-Zugänge verwalten (Edge Function admin-users) */
export async function adminUsers(action, payload = {}) {
  const c = await sb();
  const {data, error} = await c.functions.invoke('admin-users', {body: {action, ...payload}});
  if (error) {
    let msg = error.message;
    try { const b = await error.context.json(); if (b && b.error) msg = b.error; } catch { /* Antwort ohne JSON */ }
    throw new Error(errText(msg));
  }
  return data;
}

/* ---------- Counter (Token aus dem QR-Code) ---------- */
export async function rpc(name, args) { return check(await (await sb()).rpc(name, args)); }
