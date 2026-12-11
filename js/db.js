/* =========================================================================
   Datenzugriff – alle Aufrufe an Supabase laufen über dieses Modul.
   Für Oberflächentests kann window.__DART_DB__ ein Objekt mit derselben
   Schnittstelle sein (siehe test/mockdb.js).
   ========================================================================= */
import {SUPABASE_URL, SUPABASE_ANON_KEY, ADMIN_EMAIL_DOMAIN} from './config.js';

const SB_ESM = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
let client = null, apiInstance = null;

export const isConfigured = () => !!window.__DART_DB__ || (!SUPABASE_URL.includes('DEIN-PROJEKT') && !SUPABASE_ANON_KEY.includes('DEIN-'));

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
  if (/entry_players_player_id_fkey|violates foreign key.*players/i.test(m)) return 'Spieler ist noch einem Startplatz zugeordnet.';
  if (/duplicate key.*boards_tournament_id_number/i.test(m)) return 'Diese Scheibennummer gibt es schon.';
  return m;
}
const check = ({data, error}) => { if (error) throw new Error(errText(error)); return data; };
export const usernameToEmail = u => `${String(u).trim().toLowerCase()}@${ADMIN_EMAIL_DOMAIN}`;

/** Einheitliche Schnittstelle für die Oberfläche */
export async function api() {
  if (window.__DART_DB__) return window.__DART_DB__;
  if (apiInstance) return apiInstance;
  const c = await sb();
  const T = t => c.from(t);
  const rpc = async (name, args) => check(await c.rpc(name, args));

  apiInstance = {
    /* ---------- Anmeldung ---------- */
    async login(username, password) {
      check(await c.auth.signInWithPassword({email: usernameToEmail(username), password}));
      const admin = await this.currentAdmin();
      if (!admin) { await c.auth.signOut(); throw new Error('Dieser Zugang ist kein (aktiver) Admin.'); }
      return admin;
    },
    async logout() { await c.auth.signOut(); },
    async currentAdmin() {
      const {data} = await c.auth.getSession();
      if (!data.session) return null;
      const {data: row} = await T('admins').select('user_id, username, display_name, active').eq('user_id', data.session.user.id).maybeSingle();
      return row && row.active ? row : null;
    },
    async adminUsers(action, payload = {}) {
      const {data, error} = await c.functions.invoke('admin-users', {body: {action, ...payload}});
      if (error) {
        let msg = error.message;
        try { const b = await error.context.json(); if (b && b.error) msg = b.error; } catch { /* keine JSON-Antwort */ }
        throw new Error(errText(msg));
      }
      return data;
    },

    /* ---------- Spieler ---------- */
    async listPlayers() { return check(await T('players').select('*').order('name')); },
    async savePlayer(p) {
      const row = {name: p.name, nickname: p.nickname || null, birth_year: p.birth_year || null, walkon_song: p.walkon_song || null,
        notes: p.notes || null, archived: !!p.archived};
      if (p.id) return check(await T('players').update(row).eq('id', p.id).select().single());
      return check(await T('players').insert(row).select().single());
    },
    async deletePlayer(id) { check(await T('players').delete().eq('id', id)); },

    /* ---------- Turniere ---------- */
    async listTournaments() { return check(await T('tournaments').select('*').order('event_date', {ascending: false, nullsFirst: true}).order('created_at', {ascending: false})); },
    async getTournament(id) { return check(await T('tournaments').select('*').eq('id', id).single()); },
    async saveTournament(t) {
      const {id, created_at, ...row} = t;
      if (id) return check(await T('tournaments').update(row).eq('id', id).select().single());
      return check(await T('tournaments').insert(row).select().single());
    },
    async deleteTournament(id) { check(await T('tournaments').delete().eq('id', id)); },

    /* ---------- Startplätze ---------- */
    async listEntries(tid) {
      const rows = check(await T('entries').select('*, entry_players(player_id)').eq('tournament_id', tid).order('created_at'));
      return rows.map(({entry_players, ...e}) => ({...e, player_ids: (entry_players || []).map(x => x.player_id)}));
    },
    async saveEntry(e, playerIds) {
      const row = {tournament_id: e.tournament_id, kind: e.kind, name: e.name, seed: e.seed || null,
        checked_in: !!e.checked_in, withdrawn: !!e.withdrawn};
      const saved = e.id ? check(await T('entries').update(row).eq('id', e.id).select().single())
        : check(await T('entries').insert(row).select().single());
      if (playerIds) {
        check(await T('entry_players').delete().eq('entry_id', saved.id));
        if (playerIds.length) check(await T('entry_players').insert(playerIds.map(pid => ({entry_id: saved.id, player_id: pid}))));
      }
      return saved;
    },
    async patchEntries(ids, patch) { if (ids.length) check(await T('entries').update(patch).in('id', ids)); },
    async deleteEntry(id) { check(await T('entries').delete().eq('id', id)); },

    /* ---------- Scheiben ---------- */
    async listBoards(tid) {
      const rows = check(await T('boards').select('*, board_tokens(token)').eq('tournament_id', tid).order('number'));
      return rows.map(({board_tokens, ...b}) => ({...b, token: Array.isArray(board_tokens) ? board_tokens[0]?.token : board_tokens?.token}));
    },
    async addBoard(tid, number, name) { return check(await T('boards').insert({tournament_id: tid, number, name: name || null}).select().single()); },
    async updateBoard(id, patch) { check(await T('boards').update(patch).eq('id', id)); },
    async deleteBoard(id) { check(await T('boards').delete().eq('id', id)); },
    async rotateToken(boardId) { return rpc('admin_rotate_board_token', {p_board: boardId}); },

    /* ---------- Turnierbaum & Spiele ---------- */
    async listRounds(tid) { return check(await T('rounds').select('*').eq('tournament_id', tid).order('sort')); },
    async listMatches(tid) { return check(await T('matches').select('*').eq('tournament_id', tid).order('key')); },
    async createBracket(tid, bracket, formats) { return rpc('admin_create_bracket', {p_tournament: tid, p_bracket: bracket, p_formats: formats}); },
    async discardBracket(tid) {
      check(await T('matches').delete().eq('tournament_id', tid));
      check(await T('rounds').delete().eq('tournament_id', tid));
    },
    async setRoundFormat(roundId, sets, legs) { return rpc('admin_set_round_format', {p_round: roundId, p_sets: sets, p_legs: legs}); },
    async startTournament(tid) { return rpc('admin_start_tournament', {p_tournament: tid}); },
    async assignBoards(tid) { return rpc('admin_assign_boards', {p_tournament: tid}); },
    async setMatchBoard(mid, boardId) { return rpc('admin_set_board', {p_match: mid, p_board: boardId}); },
    async setResult(mid, side, setsA, setsB, legsA, legsB, walkover) {
      return rpc('admin_set_result', {p_match: mid, p_winner_side: side, p_sets_a: setsA, p_sets_b: setsB, p_legs_a: legsA, p_legs_b: legsB, p_walkover: !!walkover});
    },

    /* ---------- Echtzeit ---------- */
    subscribeTournament(tid, cb) {
      const ch = c.channel('t-' + tid);
      for (const t of ['matches', 'rounds']) ch.on('postgres_changes', {event: '*', schema: 'public', table: t, filter: 'tournament_id=eq.' + tid}, cb);
      ch.on('postgres_changes', {event: '*', schema: 'public', table: 'tournaments', filter: 'id=eq.' + tid}, cb);
      ch.subscribe();
      return () => c.removeChannel(ch);
    },

    /* ---------- Counter (Token aus dem QR-Code) ---------- */
    rpc,
    /** Anwesenheit je Scheibe: erkennt, ob ein zweites Gerät dieselbe Scheibe zählt */
    boardPresence(boardId, info, onSync) {
      const ch = c.channel('board-' + boardId, {config: {presence: {key: info.device}}});
      ch.on('presence', {event: 'sync'}, () => {
        const st = ch.presenceState();
        onSync(Object.entries(st).map(([key, metas]) => ({key, ...metas[metas.length - 1]})));
      });
      ch.subscribe(status => { if (status === 'SUBSCRIBED') ch.track(info); });
      return () => c.removeChannel(ch);
    },
  };
  return apiInstance;
}
