// =====================================================================
// Edge Function „admin-users“ – Admin-Zugänge verwalten (ohne E-Mail-Versand)
// Nur angemeldete, aktive Admins dürfen sie aufrufen.
// Benutzer anlegen geht bei Supabase nur mit dem geheimen Service-Schlüssel –
// der steht hier automatisch als Umgebungsvariable bereit und verlässt den Server nie.
//
// Aktionen (POST, JSON):
//   {action: 'list'}
//   {action: 'create', username, password, display_name?}
//   {action: 'reset_password', user_id, password}
//   {action: 'set_active', user_id, active}
// =====================================================================
import {createClient} from 'npm:@supabase/supabase-js@2';

export const EMAIL_DOMAIN = 'dart-turnier.example';   // Platzhalter-Adressen, es werden keine Mails verschickt
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers: {...cors, 'Content-Type': 'application/json'}});
const fail = (msg: string, status = 400) => json({error: msg}, status);

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', {headers: cors});
  if (req.method !== 'POST') return fail('Nur POST erlaubt.', 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {auth: {persistSession: false}});

  // Aufrufer prüfen
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt) return fail('Nicht angemeldet.', 401);
  const {data: who, error: whoErr} = await service.auth.getUser(jwt);
  if (whoErr || !who?.user) return fail('Anmeldung ungültig – bitte neu anmelden.', 401);
  const {data: me} = await service.from('admins').select('user_id, active').eq('user_id', who.user.id).maybeSingle();
  if (!me?.active) return fail('Keine Berechtigung.', 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail('Ungültige Anfrage.'); }
  const action = String(body.action || '');

  try {
    if (action === 'list') {
      const {data, error} = await service.from('admins').select('user_id, username, display_name, active, created_at').order('username');
      if (error) throw error;
      return json({admins: data});
    }

    if (action === 'create') {
      const username = String(body.username || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!/^[a-z0-9._-]{2,32}$/.test(username)) return fail('Benutzername: 2–32 Zeichen, nur a–z, 0–9, Punkt, Minus, Unterstrich.');
      if (password.length < 8) return fail('Passwort: mindestens 8 Zeichen.');
      const {data: exists} = await service.from('admins').select('user_id').eq('username', username).maybeSingle();
      if (exists) return fail('Diesen Benutzernamen gibt es schon.');
      const {data: created, error} = await service.auth.admin.createUser({
        email: `${username}@${EMAIL_DOMAIN}`, password, email_confirm: true, user_metadata: {username},
      });
      if (error) throw error;
      const {error: insErr} = await service.from('admins').insert({
        user_id: created.user.id, username, display_name: String(body.display_name || '').trim() || null,
      });
      if (insErr) { await service.auth.admin.deleteUser(created.user.id); throw insErr; }
      return json({ok: true, user_id: created.user.id});
    }

    if (action === 'reset_password') {
      const password = String(body.password || '');
      if (password.length < 8) return fail('Passwort: mindestens 8 Zeichen.');
      const {error} = await service.auth.admin.updateUserById(String(body.user_id), {password});
      if (error) throw error;
      return json({ok: true});
    }

    if (action === 'set_active') {
      const target = String(body.user_id);
      const active = !!body.active;
      if (target === who.user.id && !active) return fail('Du kannst dich nicht selbst sperren.');
      if (!active) {
        const {count} = await service.from('admins').select('*', {count: 'exact', head: true}).eq('active', true);
        if ((count || 0) <= 1) return fail('Der letzte aktive Admin kann nicht gesperrt werden.');
      }
      const {error} = await service.from('admins').update({active}).eq('user_id', target);
      if (error) throw error;
      // gesperrte Admins zusätzlich abmelden
      if (!active) await service.auth.admin.updateUserById(target, {ban_duration: '876000h'});
      else await service.auth.admin.updateUserById(target, {ban_duration: 'none'});
      return json({ok: true});
    }

    return fail('Unbekannte Aktion.');
  } catch (e) {
    return fail((e as Error).message || 'Unbekannter Fehler.', 500);
  }
});
