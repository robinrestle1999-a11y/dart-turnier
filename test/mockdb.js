// In-Memory-Attrappe der Datenschnittstelle (js/db.js → api()) für Oberflächentests ohne Supabase.
// Turnierbaum-Regeln kommen aus der echten Engine.
import {initState, reportResult} from '../js/engine/bracket.js';

const uid = () => crypto.randomUUID();
const D = {visits: [], members: [], admins: [{user_id: 'u1', username: 'robin', display_name: 'Robin', active: true}], players: [], tournaments: [], entries: [], boards: [], T: {}};
let logged = true;

function rowsFor(tid) {
  const T = D.T[tid]; if (!T) return [];
  const rid = Object.fromEntries(T.rounds.map(r => [r.key, r.id]));
  return T.st.matches.map(m => {
    const x = T.extra[m.key] ||= {};
    let status = m.status;
    if (status === 'ready' && x.board_id) status = x.live ? 'live' : 'queued';
    if (m.status === 'done') status = 'done';
    return {id: x.id ||= uid(), tournament_id: tid, round_id: rid[m.round_key], key: m.key, bracket: m.bracket, round_no: m.round_no, position: m.position,
      entry_a: m.a.entry || null, entry_b: m.b.entry || null, bye_a: !!m.a.bye, bye_b: !!m.b.bye,
      winner_to_key: m.winner_to?.match || null, winner_to_slot: m.winner_to?.slot || null, loser_to_key: m.loser_to?.match || null, loser_to_slot: m.loser_to?.slot || null,
      reset_key: m.reset_match, conditional: m.conditional, status, board_id: status === 'queued' || status === 'live' ? x.board_id : null,
      first_starter: x.first || null, sets_to_win: x.sets_to_win ?? null, legs_to_win: x.legs_to_win ?? null, sets_a: x.sa || 0, sets_b: x.sb || 0, legs_a: x.la || 0, legs_b: x.lb || 0,
      legs_total_a: x.la || 0, legs_total_b: x.lb || 0, winner: m.winner || null, loser: m.loser || null,
      result_source: m.status === 'bye' ? 'bye' : x.src || null, finished_at: x.fin || null,
      queued_at: status === 'queued' || status === 'live' ? x.qat || null : null, started_at: x.live ? x.sat || null : null, released: !!x.rel};
  });
}

function assign(tid) {
  const T = D.T[tid];
  const rows = rowsFor(tid);
  const busy = new Set(rows.filter(r => ['queued', 'live'].includes(r.status)).map(r => r.board_id));
  const sched = Object.fromEntries(T.rounds.map(r => [r.id, r.sched]));
  const paused = id => { const e = D.entries.find(x => x.id === id); return !!(e && e.paused_until && new Date(e.paused_until) > new Date()); };
  const hold = Object.fromEntries(T.rounds.map(r => [r.id, !!r.needs_release]));
  const ready = rows.filter(r => r.status === 'ready' && !paused(r.entry_a) && !paused(r.entry_b) && (!hold[r.round_id] || r.released)).sort((a, b) => sched[a.round_id] - sched[b.round_id] || a.position - b.position);
  for (const b of D.boards.filter(b => b.tournament_id === tid && b.active).sort((a, b) => a.number - b.number)) {
    if (busy.has(b.id)) continue;
    const m = ready.shift(); if (!m) break;
    T.extra[m.key].board_id = b.id; T.extra[m.key].qat = window.__QAT__ || new Date().toISOString();
  }
}

window.__DART_DB__ = {
  // Sitzung: standardmäßig Admin; sessionStorage 'role' = 'none' | 'manager' für Tests der Turnierleitung
  _role() { return sessionStorage.getItem('role') || 'admin'; },
  _access() { return JSON.parse(sessionStorage.getItem('access') || '[]'); },
  async login(u, p) { if (u === 'robin' && p === 'geheim123') { sessionStorage.setItem('role', 'admin'); return this.session(); } throw new Error('Benutzername oder Passwort falsch.'); },
  async logout() { sessionStorage.setItem('role', 'none'); sessionStorage.removeItem('access'); },
  async session() {
    const r = this._role(); if (r === 'none') return null;
    return {user: {id: r}, admin: r === 'admin' ? D.admins[0] : null, anonymous: r !== 'admin',
      tournaments: r === 'admin' ? D.tournaments.map(t => t.id) : this._access().filter(id => D.tournaments.some(t => t.id === id))};
  },
  async ensureSession() { if (this._role() === 'none') sessionStorage.setItem('role', 'manager'); },
  async unlockByCode(code, pw) {
    await this.ensureSession();
    const t = D.tournaments.find(x => x.code === String(code).toUpperCase().replace(/[^A-Z0-9]/g, ''));
    if (!t || t._pw !== pw) throw new Error('Turnier-ID oder Passwort falsch.');
    sessionStorage.setItem('access', JSON.stringify([...new Set([...this._access(), t.id])]));
    return t.id;
  },
  async publicTournamentId(code) { const t = D.tournaments.find(x => x.code === String(code).toUpperCase().replace(/[^A-Z0-9]/g, '')); return t && t.is_public ? t.id : null; },
  async createTournament({code, name, date, format, password}) {
    if (this._role() !== 'admin' && code !== (D.code || '\u0000')) throw new Error('Vereins-Code falsch.');
    if (!password || password.length < 6) throw new Error('Das Passwort braucht mindestens 6 Zeichen.');
    await this.ensureSession();
    const t = await this.saveTournament({name, event_date: date || null, format});
    D.tournaments.find(x => x.id === t.id)._pw = password;
    if (this._role() !== 'admin') sessionStorage.setItem('access', JSON.stringify([...this._access(), t.id]));
    if (this._role() !== 'admin') sessionStorage.setItem('owned', JSON.stringify([...JSON.parse(sessionStorage.getItem('owned') || '[]'), t.id]));
    return t.id;
  },
  async setTournamentPassword(tid, pw) { D.tournaments.find(x => x.id === tid)._pw = pw; },
  async tournamentHasPassword(tid) { return !!D.tournaments.find(x => x.id === tid)._pw; },
  async setCreateCode(code) { D.code = code; },
  async createCodeSet() { return !!D.code; },
  async adminUsers(action) { if (action === 'list') return {admins: D.admins}; return {ok: true}; },
  async playerStats() { return D.players.slice(0, 2).map((p, i) => ({player_id: p.id, darts: 300, points: 4000 + i * 900, matches: 5 + i})); },
  async playerProfile(id) {
    if (id !== D.players[0].id) return {tournaments: [], matches: [], visits: []};
    const v = (m, t, leg, no, score, rest, x = {}) => ({tournament_id: t, match_id: m, out_mode: 'double', set_no: 1, leg_no: leg, visit_no: no, score, darts: 3, bust: false, checkout: false, rest_before: rest, ...x});
    return {tournaments: [{id: 'tA', name: 'Grand Slam 2026', date: '2026-12-28', start_score: 501, out_mode: 'double', entry: 'X', team: false}, {id: 'tB', name: 'Sommerturnier', date: '2026-07-01', start_score: 501, out_mode: 'double', entry: 'Duo', team: true}],
      matches: [{id: 'm1', tournament_id: 'tA', round: 'WB-Runde 1', team: false, opponent: 'Häge', won: true, for: 2, against: 1, source: 'counter', at: null}, {id: 'm2', tournament_id: 'tB', round: 'Finale', team: true, opponent: 'Die Zwei', won: false, for: 0, against: 2, source: 'counter', at: null}],
      visits: [v('m1', 'tA', 1, 1, 180, 501), v('m1', 'tA', 1, 2, 141, 321), v('m1', 'tA', 1, 3, 140, 180), v('m1', 'tA', 1, 4, 60, 40, {bust: true}), v('m1', 'tA', 1, 5, 40, 40, {checkout: true, darts: 1})]};
  },
  async listPlayerDetails() { return D.details || []; },
  async savePlayerDetails(id, d) { D.details = (D.details || []).filter(x => x.player_id !== id).concat([{player_id: id, ...d}]); },

  async listPlayers() {
    const r = this._role(), acc = this._access();
    return [...D.players].filter(p => r === 'admin' || (!p.tournament_id && acc.length) || acc.includes(p.tournament_id)).sort((a, b) => a.name.localeCompare(b.name));
  },
  async savePlayer(p) {
    if (p.id) { Object.assign(D.players.find(x => x.id === p.id), p); return D.players.find(x => x.id === p.id); }
    const n = {archived: false, ...p, id: uid()}; D.players.push(n); return n;
  },
  async deletePlayers(ids) {
    const blocked = [];
    const used = id => D.entries.filter(e => (e.player_ids || []).includes(id));
    for (const id of ids) {
      const p = D.players.find(x => x.id === id); if (!p) continue;
      const u = used(id);
      if (u.length) blocked.push({name: p.name, tournaments: [...new Set(u.map(e => (D.tournaments.find(t => t.id === e.tournament_id) || {}).name))].join(', ')});
      else D.players = D.players.filter(x => x.id !== id);
    }
    return {deleted: ids.length - blocked.length, blocked};
  },

  async listTournaments() { return D.tournaments; },
  async getLogo(tid) { return (D.logos || {})[tid] || null; },
  async saveLogo(tid, data) { (D.logos ||= {})[tid] = data; },
  async deleteLogo(tid) { if (D.logos) delete D.logos[tid]; },
  async myRights(tid) { const r = this._role(); return {manage: true, owner: r === 'admin' || JSON.parse(sessionStorage.getItem('owned') || '[]').includes(tid), admin: r === 'admin'}; },
  async getTournament(id) { return {...D.tournaments.find(t => t.id === id)}; },
  async saveTournament(t) {
    if (t.id && D.tournaments.some(x => x.id === t.id)) { const o = D.tournaments.find(x => x.id === t.id); Object.assign(o, t); return {...o}; }
    const n = {status: 'draft', format: 'double_ko', start_score: 501, out_mode: 'double', input_mode: 'visit', grand_final_reset: true, third_place: false,
      seeding: 'random', ask_double_darts: false, is_public: true, code: Math.random().toString(36).slice(2, 8).toUpperCase().replace(/[01IOL]/g, 'X'), ...t, id: t.id || uid()};
    D.tournaments.push(n); return {...n};
  },
  async deleteTournament(id) { D.tournaments = D.tournaments.filter(t => t.id !== id); D.players = D.players.filter(p => p.tournament_id !== id); },

  async listEntries(tid) { return D.entries.filter(e => e.tournament_id === tid).map(e => ({...e, player_ids: [...e.player_ids]})); },
  async saveEntry(e, pids) {
    let o = e.id && D.entries.find(x => x.id === e.id);
    if (o) Object.assign(o, e); else { o = {checked_in: false, withdrawn: false, seed: null, player_ids: [], ...e, id: uid()}; D.entries.push(o); }
    if (pids) o.player_ids = [...pids];
    return o;
  },
  async patchEntries(ids, patch) { D.entries.filter(e => ids.includes(e.id)).forEach(e => Object.assign(e, patch)); },
  async deleteEntry(id) { D.entries = D.entries.filter(e => e.id !== id); },

  async listBoards(tid) { return D.boards.filter(b => b.tournament_id === tid).sort((a, b) => a.number - b.number).map(b => ({...b})); },
  async addBoard(tid, number) { const b = {id: uid(), tournament_id: tid, number, name: null, active: true, token: uid().replace(/-/g, '')}; D.boards.push(b); return b; },
  async updateBoard(id, patch) {
    const b = D.boards.find(x => x.id === id), was = b.active; Object.assign(b, patch);
    if ('active' in patch && patch.active !== was) {
      if (!patch.active) for (const r of rowsFor(b.tournament_id)) if (r.status === 'queued' && r.board_id === id) D.T[b.tournament_id].extra[r.key].board_id = null;
      if ((D.tournaments.find(t => t.id === b.tournament_id) || {}).status === 'running') assign(b.tournament_id);
    }
  },
  async deleteBoard(id) { D.boards = D.boards.filter(b => b.id !== id); },
  async rotateToken(id) { const b = D.boards.find(x => x.id === id); b.token = uid().replace(/-/g, ''); return b.token; },

  async listRounds(tid) { return D.T[tid] ? D.T[tid].rounds.map(r => ({...r})) : []; },
  async listMatches(tid) { return rowsFor(tid); },
  async createBracket(tid, bracket, formats) {
    D.T[tid] = {bracket, st: initState(bracket), extra: {},
      rounds: bracket.rounds.map(r => ({id: uid(), tournament_id: tid, key: r.key, bracket: r.bracket, round_no: r.round_no, name: r.name, sort: r.order, sched: r.sched,
        sets_to_win: formats[r.key].sets, legs_to_win: formats[r.key].legs}))};
  },
  async discardBracket(tid) { delete D.T[tid]; },
  async setRoundRelease(rid, on) {
    for (const [tid, T] of Object.entries(D.T)) {
      const r = T.rounds.find(x => x.id === rid); if (!r) continue;
      r.needs_release = on;
      if (on) for (const m of rowsFor(tid)) if (m.round_id === rid && m.status === 'queued' && !m.released) delete T.extra[m.key].board_id;
      assign(tid);
    }
  },
  async releaseMatch(mid, boardId) {
    for (const [tid, T] of Object.entries(D.T)) {
      const rows = rowsFor(tid), m = rows.find(x => x.id === mid); if (!m) continue;
      if (!['ready', 'queued'].includes(m.status)) throw new Error('Nur wartende Spiele können freigegeben werden.');
      const x = T.extra[m.key]; x.rel = true;
      if (boardId) {
        const b = D.boards.find(y => y.id === boardId);
        if (rows.some(o => o.board_id === boardId && o.status === 'live' && o.id !== mid)) throw new Error(`Auf Scheibe ${b.number} läuft gerade ein Spiel – bitte danach freigeben oder eine andere Scheibe wählen.`);
        for (const o of rows) if (o.board_id === boardId && o.status === 'queued' && o.id !== mid) delete T.extra[o.key].board_id;
        x.board_id = boardId; x.qat = new Date().toISOString();
      }
      assign(tid);
    }
  },
  async setRoundFormat(rid, sets, legs) {
    for (const T of Object.values(D.T)) { const r = T.rounds.find(x => x.id === rid); if (r) { r.sets_to_win = sets; r.legs_to_win = legs; } }
    return 0;
  },
  async startTournament(tid) { D.tournaments.find(t => t.id === tid).status = 'running'; assign(tid); },
  async assignBoards(tid) { assign(tid); },
  async pauseEntry(eid, until) {
    const e = D.entries.find(x => x.id === eid); e.paused_until = until && new Date(until) > new Date() ? until : null;
    if (e.paused_until) for (const r of rowsFor(e.tournament_id)) if (r.status === 'queued' && (r.entry_a === eid || r.entry_b === eid)) D.T[e.tournament_id].extra[r.key].board_id = null;
    if (D.tournaments.find(t => t.id === e.tournament_id).status === 'running') assign(e.tournament_id);
  },
  async setMatchBoard(mid, boardId) {
    for (const T of Object.values(D.T)) for (const [k, x] of Object.entries(T.extra)) if (x.id === mid) { x.board_id = boardId; x.rel = !!boardId; }
  },
  async setResult(mid, side, sa, sb, la, lb, wo) {
    for (const [tid, T] of Object.entries(D.T)) for (const [k, x] of Object.entries(T.extra)) if (x.id === mid) {
      const m = T.st.byKey[k];
      Object.assign(x, {sa, sb, la, lb, src: wo ? 'walkover' : 'admin', fin: new Date().toISOString(), board_id: null});
      reportResult(T.st, k, side === 'a' ? m.a.entry : m.b.entry);
      (T.history ||= []).push({k, w: side === 'a' ? m.a.entry : m.b.entry});
      if (T.st.matches.every(mm => ['done', 'bye', 'skipped'].includes(mm.status))) D.tournaments.find(t => t.id === tid).status = 'finished';
      else if (D.tournaments.find(t => t.id === tid).status === 'running') assign(tid);
      return;
    }
  },
  async reopenMatch(mid) {
    for (const [tid, T] of Object.entries(D.T)) for (const [k, x] of Object.entries(T.extra)) if (x.id === mid) {
      const rest = (T.history || []).filter(h => h.k !== k);
      const st = initState(T.bracket);
      for (const h of rest) {
        const mm = st.byKey[h.k];
        if (!['ready', 'live'].includes(mm.status) || (mm.a.entry !== h.w && mm.b.entry !== h.w)) throw new Error('Das Folgespiel hat schon begonnen – erst dieses Spiel korrigieren.');
        reportResult(st, h.k, h.w);
      }
      T.st = st; T.history = rest; Object.assign(x, {sa: 0, sb: 0, la: 0, lb: 0, src: null, fin: null, board_id: null, live: false});
      const t = D.tournaments.find(q => q.id === tid); if (t.status === 'finished') t.status = 'running';
      return;
    }
  },
  subscribeTournament() { return () => {}; },
  // öffentliche Live-Daten
  async listEntriesPublic(tid) { return this.listEntries(tid); },
  async listBoardsPublic(tid) { return this.listBoards(tid); },
  async listVisits(tid) { return D.visits.filter(v => v.tournament_id === tid); },
  async listMatchVisits(mid) { return D.visits.filter(v => v.match_id === mid); },
  async entryMembers(tid) { return D.members.filter(m => m.tid === tid); },
  async ping() { if (window.__OFFLINE__) throw new Error('offline'); },
  subscribeLive(tid, onMatch, onVisit) { this._onVisit = onVisit; this._onMatch = onMatch; return () => {}; },
  async _screen(sc) { await this.saveTournament({id: 'T1', screen: sc}); this._onMatch && this._onMatch({}); },
  _pushVisit(v) { D.visits.push(v); this._onVisit && this._onVisit({eventType: 'INSERT', new: v}); },
  // nur für Tests: Spiel live schalten, Aufnahmen und Walk-on-Songs hinterlegen
  _setScore(mid, o) { for (const T of Object.values(D.T)) for (const x of Object.values(T.extra)) if (x.id === mid) Object.assign(x, o); },
  _setLive(mid, first) { for (const T of Object.values(D.T)) for (const x of Object.values(T.extra)) if (x.id === mid) { x.live = true; x.first = first; } },
  _addVisits(vs) { D.visits.push(...vs); },
  _replaceVisits(mid, vs) { D.visits = D.visits.filter(v => v.match_id !== mid).concat(vs); this._onMatch && this._onMatch({new: {id: mid}}); },
  _addMember(m) { D.members.push(m); },
  async rpc() { throw new Error('nicht in der Attrappe'); },
};
