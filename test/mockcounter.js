// Attrappe des Servers für den Counter-Test. Zustand liegt in sessionStorage (übersteht Neuladen).
// sessionStorage 'offline' simuliert einen Netzausfall, 'other' ein zweites Gerät (beides übersteht Neuladen).
import {matchState} from '../js/engine/x01.js';

const K = 'mock-counter-server';
const fresh = () => ({
  board: {id: 'b3', number: 3, name: 'am Fenster'},
  tournament: {id: 't1', name: 'Testturnier', status: 'running', start_score: 501, out_mode: 'double', input_mode: 'visit', ask_double_darts: false},
  matches: [
    {id: 'm1', key: 'W1-1', status: 'queued', round: 'WB-Runde 1', sets_to_win: 0, legs_to_win: 2, first_starter: null,
      a: {id: 'e1', name: 'Anna'}, b: {id: 'e2', name: 'Die Doppelpacker'}, visits: []},
    {id: 'm2', key: 'W1-2', status: 'queued', round: 'WB-Runde 1', sets_to_win: 0, legs_to_win: 2, first_starter: null,
      a: {id: 'e3', name: 'Ben'}, b: {id: 'e4', name: 'Chris'}, visits: []},
  ],
  calls: 0,
});
const S = () => JSON.parse(sessionStorage.getItem(K) || 'null') || fresh();
const W = s => sessionStorage.setItem(K, JSON.stringify(s));

window.__MOCK__ = {state: S, reset: () => W(fresh())};

window.__DART_DB__ = {
  async rpc(name, args) {
    await new Promise(r => setTimeout(r, 20));
    if (sessionStorage.getItem('offline')) throw new Error('Keine Verbindung zum Server.');
    const s = S(); s.calls++;
    const cur = s.matches.find(m => m.status !== 'done');
    const out = (() => {
      if (args.p_token !== 'abc') throw new Error('Ungültiger QR-Code – bitte bei der Turnierleitung melden.');
      if (name === 'counter_logo') return s.logo || null;
      if (name === 'counter_state') return {board: s.board, tournament: s.tournament, match: cur ? JSON.parse(JSON.stringify(cur)) : null};
      const m = s.matches.find(x => x.id === (args.p_match || (args.p_visit && args.p_visit.match_id)));
      if (!m) throw new Error('Dieses Spiel ist nicht dieser Scheibe zugeteilt.');
      if (name === 'counter_start') { if (m.status !== 'live') { m.status = 'live'; m.first_starter = args.p_first; } return null; }
      if (name === 'counter_visit') {
        const v = args.p_visit;
        if (m.visits.some(x => x.id === v.id)) return {ok: true, duplicate: true};
        if (m.status !== 'live') throw new Error(`Das Spiel läuft nicht (${m.status}).`);
        if (m.visits.some(x => x.seq_no === v.seq_no)) throw new Error('Aufnahme-Nummer bereits vergeben – Spielstand wird neu geladen.');
        const {match_id, ...rest} = v; m.visits.push(rest); return {ok: true};
      }
      if (name === 'counter_undo') {
        const last = m.visits[m.visits.length - 1];
        if (!last) return null;
        if (last.id !== args.p_visit) throw new Error('Nur die letzte Aufnahme kann zurückgenommen werden.');
        m.visits.pop(); return null;
      }
      if (name === 'counter_finish') {
        if (m.status === 'done') return {ok: true, duplicate: true};
        const st = matchState({format: {sets: m.sets_to_win, legs: m.legs_to_win}, firstStarter: m.first_starter, visits: [...m.visits].sort((a, b) => a.seq_no - b.seq_no)});
        if (!st.winner) throw new Error('Laut Aufnahmen steht noch kein Sieger fest.');
        m.status = 'done'; m.winner = st.winner; return {ok: true, winner_side: st.winner};
      }
      throw new Error('unbekannt ' + name);
    })();
    W(s);
    return out;
  },
  boardPresence(boardId, info, onSync) { setTimeout(() => onSync(sessionStorage.getItem('other') ? [{key: info.device}, {key: 'x'}] : [{key: info.device}]), 50); return () => {}; },
};
