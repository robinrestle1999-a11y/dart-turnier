/* =========================================================================
   Datenzugriff – alle Aufrufe an Supabase laufen über dieses Modul.
   Für Oberflächentests kann window.__DART_DB__ ein Objekt mit derselben
   Schnittstelle sein (siehe test/mockdb.js).
   ========================================================================= */
import {SUPABASE_URL, SUPABASE_ANON_KEY, ADMIN_EMAIL_DOMAIN} from './config.js';

const VISIT_COLS = 'id, match_id, entry_id, side, seq_no, set_no, leg_no, visit_no, score, darts, bust, checkout, darts_on_double, created_at';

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
    /* ---------- Anmeldung ----------
       Zwei Wege: Gesamt-Admin (Benutzername/Passwort) oder Turnierleitung per
       Turnier-Passwort (unsichtbare anonyme Sitzung je Gerät). */
    async login(username, password) {
      check(await c.auth.signInWithPassword({email: usernameToEmail(username), password}));
      const s = await this.session();
      if (!s.admin) { await c.auth.signOut(); throw new Error('Dieser Zugang ist kein (aktiver) Admin.'); }
      return s;
    },
    async logout() { await c.auth.signOut(); },
    /** {user, admin, anonymous, tournaments:[ids]} oder null ohne Sitzung */
    async session() {
      const {data} = await c.auth.getSession();
      if (!data.session) return null;
      const user = data.session.user;
      const {data: row} = await T('admins').select('user_id, username, display_name, active').eq('user_id', user.id).maybeSingle();
      const ids = check(await c.rpc('my_tournaments')) || [];
      return {user, admin: row && row.active ? row : null, anonymous: !!user.is_anonymous,
        tournaments: ids.map(x => typeof x === 'string' ? x : x.my_tournaments)};
    },
    async ensureSession() {
      const {data} = await c.auth.getSession();
      if (data.session) return;
      const {error} = await c.auth.signInAnonymously();
      if (error) throw new Error(/anonymous|Signups not allowed/i.test(error.message)
        ? 'Anmeldung ohne Konto ist in Supabase noch nicht freigeschaltet (siehe Anleitung).' : errText(error));
    },
    /** Turnier mit Turnier-ID + Passwort freischalten, liefert die interne ID */
    async unlockByCode(code, password) {
      await this.ensureSession();
      const r = check(await c.rpc('unlock_tournament_by_code', {p_code: code, p_password: password}));
      if (!r || !r.ok) throw new Error((r && r.message) || 'Turnier-ID oder Passwort falsch.');
      return r.id;
    },
    /** Öffentliches Turnier per Turnier-ID finden (für Besucher) */
    async publicTournamentId(code) { return check(await c.rpc('public_tournament_by_code', {p_code: code})); },
    async createTournament({code, name, date, format, password}) {
      await this.ensureSession();
      return check(await c.rpc('create_tournament', {p_code: code || null, p_name: name, p_date: date || null, p_format: format, p_password: password}));
    },
    async setTournamentPassword(tid, password) { check(await c.rpc('set_tournament_password', {p_tournament: tid, p_password: password})); },
    async tournamentHasPassword(tid) { return check(await c.rpc('tournament_has_password', {p_tournament: tid})); },
    async setCreateCode(code) { check(await c.rpc('admin_set_create_code', {p_code: code})); },
    async createCodeSet() { return check(await c.rpc('admin_create_code_set')); },
    async adminUsers(action, payload = {}) {
      const {data, error} = await c.functions.invoke('admin-users', {body: {action, ...payload}});
      if (error) {
        let msg = error.message;
        try { const b = await error.context.json(); if (b && b.error) msg = b.error; } catch { /* keine JSON-Antwort */ }
        throw new Error(errText(msg));
      }
      return data;
    },

    /* ---------- Spieler (gemeinsam: tournament_id null, privat: tournament_id gesetzt) ---------- */
    async listPlayers() { return check(await T('players').select('*').order('name')); },
    async savePlayer(p) {
      const row = {name: p.name, nickname: p.nickname || null, walkon_song: p.walkon_song || null,
        archived: !!p.archived, tournament_id: p.tournament_id || null, is_test: !!p.is_test};
      if (p.id) return check(await T('players').update(row).eq('id', p.id).select().single());
      return check(await T('players').insert(row).select().single());
    },
    /** löscht nur Spieler, die in keinem Turnier stehen → {deleted, blocked:[{name, tournaments}]} */
    async deletePlayers(ids) { return rpc('admin_delete_players', {p_ids: ids}); },
    /** Geburtsjahr/Notizen – nur Gesamt-Admins */
    async listPlayerDetails() { return check(await T('player_details').select('*')); },
    async savePlayerDetails(id, d) {
      check(await T('player_details').upsert({player_id: id, birth_year: d.birth_year || null, notes: d.notes || null}));
    },

    /** Kennzahlen aller Spieler über alle Turniere / einzelner Spieler – nur Gesamt-Admins */
    async playerStats() { return rpc('admin_player_stats'); },
    async playerProfile(id) { return rpc('admin_player_profile', {p_player: id}); },
    /** Gegner fürs Training (ohne Anmeldung) */
    async trainingOpponents() { return rpc('training_opponents'); },

    /* ---------- Turniere ---------- */
    async listTournaments() { return check(await T('tournaments').select('*').order('event_date', {ascending: false, nullsFirst: true}).order('created_at', {ascending: false})); },
    // Darstellung: Logo je Turnier (Farbpalette steht in tournaments.theme)
    async getLogo(tid) { const r = check(await T('tournament_logos').select('data').eq('tournament_id', tid).maybeSingle()); return r ? r.data : null; },
    async saveLogo(tid, data) { check(await T('tournament_logos').upsert({tournament_id: tid, data, updated_at: new Date().toISOString()})); },
    async deleteLogo(tid) { check(await T('tournament_logos').delete().eq('tournament_id', tid)); },
    async counterLogo(token) { return check(await c.rpc('counter_logo', {p_token: token})); },
    async myRights(tid) { return check(await c.rpc('my_rights', {p_tournament: tid})); },
    async getTournament(id) { return check(await T('tournaments').select('*').eq('id', id).single()); },
    async saveTournament(t) {
      const {id, created_at, created_by, ...row} = t;
      if (id) return check(await T('tournaments').update(row).eq('id', id).select().single());
      return check(await T('tournaments').insert(row).select().single());
    },
    async deleteTournament(id) {
      const rows = check(await T('tournaments').delete().eq('id', id).select('id'));
      if (!rows || !rows.length) throw new Error('Löschen nicht erlaubt – nur Admins oder wer das Turnier angelegt hat.');
    },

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
    /** Startplatz pausieren bis Zeitpunkt (ISO) oder 'infinity'; null = zurück */
    async pauseEntry(eid, until) { return rpc('admin_pause_entry', {p_entry: eid, p_until: until}); },
    async setRoundRelease(roundId, on) { return rpc('admin_set_round_release', {p_round: roundId, p_on: on}); },
    async releaseMatch(mid, boardId = null) { return rpc('admin_release_match', {p_match: mid, p_board: boardId}); },
    async setMatchBoard(mid, boardId) { return rpc('admin_set_board', {p_match: mid, p_board: boardId}); },
    async reopenMatch(mid) { return rpc('admin_reopen_match', {p_match: mid}); },
    async setResult(mid, side, setsA, setsB, legsA, legsB, walkover) {
      return rpc('admin_set_result', {p_match: mid, p_winner_side: side, p_sets_a: setsA, p_sets_b: setsB, p_legs_a: legsA, p_legs_b: legsB, p_walkover: !!walkover});
    },

    /* ---------- Öffentliche Live-Daten (auch ohne Login) ---------- */
    // Abruf "seit Zeitpunkt" für die Besucher-Ansicht (statt Echtzeit-Abo)
    async listMatchesSince(tid, since) { return check(await T('matches').select('*').eq('tournament_id', tid).gte('updated_at', since).order('updated_at')); },
    async listVisitsSince(tid, since) { return check(await T('visits').select(VISIT_COLS).eq('tournament_id', tid).gte('created_at', since).order('created_at')); },
    async listVisitsForMatches(ids) { return ids.length ? check(await T('visits').select(VISIT_COLS).in('match_id', ids).order('seq_no')) : []; },
    async listVisits(tid) {
      // seitenweise, weil die Schnittstelle höchstens 1000 Zeilen je Abfrage liefert
      const out = [];
      for (let from = 0; ; from += 1000) {
        const rows = check(await T('visits').select(VISIT_COLS)
          .eq('tournament_id', tid).order('match_id').order('seq_no').range(from, from + 999));
        out.push(...rows);
        if (rows.length < 1000) break;
      }
      return out;
    },
    // ohne Zugangscodes und Spielerzuordnung – das dürfen Besucher nicht sehen
    async listEntriesPublic(tid) { return check(await T('entries').select('id, tournament_id, kind, name, seed, checked_in, withdrawn, paused_until').eq('tournament_id', tid).order('created_at')); },
    async listBoardsPublic(tid) { return check(await T('boards').select('id, tournament_id, number, name, active').eq('tournament_id', tid).order('number')); },
    async listMatchVisits(mid) {
      return check(await T('visits').select(VISIT_COLS)
        .eq('match_id', mid).order('seq_no'));
    },
    async entryMembers(tid) { return check(await c.rpc('public_entry_members', {p_tournament: tid})); },
    subscribeLive(tid, onChange, onVisit) {
      const ch = c.channel('live-' + tid);
      for (const t of ['matches', 'rounds']) ch.on('postgres_changes', {event: '*', schema: 'public', table: t, filter: 'tournament_id=eq.' + tid}, onChange);
      ch.on('postgres_changes', {event: '*', schema: 'public', table: 'tournaments', filter: 'id=eq.' + tid}, onChange);
      ch.on('postgres_changes', {event: '*', schema: 'public', table: 'visits', filter: 'tournament_id=eq.' + tid}, onVisit);
      ch.subscribe();
      return () => c.removeChannel(ch);
    },

    /** Erreichbarkeit des Servers prüfen (wirft bei Fehler) */
    async ping() { const r = await c.from('tournaments').select('id').limit(1); if (r.error) throw r.error; },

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
