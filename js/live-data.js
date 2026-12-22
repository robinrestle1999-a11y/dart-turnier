/* =========================================================================
   Live-Daten für Besucher- und TV-Ansicht: laden, in Echtzeit aktuell halten,
   daraus Spielstände, Ranglisten und Platzierungen berechnen.
   ========================================================================= */
import {api} from './db.js';
import {matchState, computeStats} from './engine/x01.js';
import {placements} from './engine/bracket.js';

/* Besucher-Handys nutzen keine Echtzeit-Verbindung (Supabase Free: max. 200 Verbindungen,
   100 Nachrichten/s), sondern fragen nur Änderungen seit dem letzten Abruf ab. */
export const POLL_MS = 5000, SLOW_MS = 30000, FULL_MS = 300000, OVERLAP_MS = 15000, FINISHED_MS = 60000;

export async function createLive(tid, onUpdate, {realtime = true, doc = globalThis.document} = {}) {
  const db = await api();
  const S = {t: null, entries: [], members: [], rounds: [], matches: [], boards: [], visits: [], byMatch: {}};
  const index = () => {
    S.byMatch = {};
    for (const v of S.visits) (S.byMatch[v.match_id] ||= []).push(v);
    for (const k in S.byMatch) S.byMatch[k].sort((a, b) => a.seq_no - b.seq_no);
  };
  const loadAll = async () => {
    const [t, entries, rounds, matches, boards, visits, members] = await Promise.all([
      db.getTournament(tid), db.listEntriesPublic(tid), db.listRounds(tid), db.listMatches(tid), db.listBoardsPublic(tid), db.listVisits(tid),
      db.entryMembers(tid).catch(() => [])]);
    Object.assign(S, {t, entries, rounds, matches, boards, visits, members});
    index();
  };
  await loadAll();

  let tm = null;
  const changed = () => { clearTimeout(tm); tm = setTimeout(async () => {
    try { [S.t, S.matches, S.rounds, S.entries] = await Promise.all([db.getTournament(tid), db.listMatches(tid), db.listRounds(tid), db.listEntriesPublic(tid)]); onUpdate(); } catch { /* nächster Versuch */ }
  }, 300); };
  const reloadMatch = {};
  const onMatch = payload => {
    changed();
    const id = payload && payload.new && payload.new.id;
    if (!id) return;
    clearTimeout(reloadMatch[id]);
    // Rücknahmen (gelöschte Aufnahmen) kommen nicht gefiltert an → Aufnahmen dieses Spiels neu holen
    reloadMatch[id] = setTimeout(async () => {
      try {
        const vs = await db.listMatchVisits(id);
        S.visits = S.visits.filter(v => v.match_id !== id).concat(vs); index(); onUpdate();
      } catch { /* egal */ }
    }, 600);
  };
  const onVisit = payload => {
    if (payload.eventType === 'INSERT' && payload.new && !S.visits.some(v => v.id === payload.new.id)) { S.visits.push(payload.new); index(); onUpdate(); }
  };
  if (!realtime && db.listMatchesSince) return pollMode(db, tid, S, index, loadAll, onUpdate, doc);

  const unsub = db.subscribeLive ? db.subscribeLive(tid, onMatch, onVisit) : () => {};
  // Sicherheitsnetz, falls Echtzeit abreißt
  const iv = setInterval(async () => { try { await loadAll(); onUpdate(); } catch { /* offline */ } }, 60000);

  return {S, reload: async () => { await loadAll(); onUpdate(); }, stop: () => { unsub(); clearInterval(iv); }};
}

const latest = (rows, k) => rows.reduce((a, r) => (r[k] && (!a || r[k] > a) ? r[k] : a), null);
const back = t => (t ? new Date(Date.parse(t) - OVERLAP_MS) : new Date(0)).toISOString();

/** Abruf-Modus: alle 5 s nur Geänderte Spiele + neue Aufnahmen, alle 30 s Teilnehmer/Runden,
 *  alle 5 min alle Spiele. Pausiert, solange die Seite im Hintergrund ist. */
export function pollMode(db, tid, S, index, loadAll, onUpdate, doc) {
  let mSince = latest(S.matches, 'updated_at'), vSince = latest(S.visits, 'created_at');
  let busy = false, lastSlow = Date.now(), lastFull = Date.now(), timer = null, stopped = false;
  const mergeMatches = ms => {
    const changed = [];
    for (const m of ms) {
      const i = S.matches.findIndex(x => x.id === m.id);
      if (i < 0) { S.matches.push(m); changed.push(m.id); }
      else if (JSON.stringify(S.matches[i]) !== JSON.stringify(m)) { S.matches[i] = m; changed.push(m.id); }
    }
    return changed;
  };
  const tick = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      const now = Date.now();
      const [ms, vs] = await Promise.all([db.listMatchesSince(tid, back(mSince)), db.listVisitsSince(tid, back(vSince))]);
      mSince = latest(ms, 'updated_at') || mSince; vSince = latest(vs, 'created_at') || vSince;
      let dirty = false;
      for (const v of vs) if (!S.visits.some(x => x.id === v.id)) { S.visits.push(v); dirty = true; }
      const changed = mergeMatches(ms);
      if (changed.length) {
        dirty = true;
        // Spiel geändert (Leg-Ende, Rückgängig, Korrektur): dessen Aufnahmen vollständig neu holen
        const fresh = await db.listVisitsForMatches(changed);
        S.visits = S.visits.filter(v => !changed.includes(v.match_id)).concat(fresh);
      }
      if (now - lastFull >= FULL_MS) {
        lastFull = lastSlow = now;
        const [t, matches, rounds, entries, boards] = await Promise.all([db.getTournament(tid), db.listMatches(tid), db.listRounds(tid), db.listEntriesPublic(tid), db.listBoardsPublic(tid)]);
        const ids = new Set(matches.map(m => m.id));
        Object.assign(S, {t, matches, rounds, entries, boards});
        S.visits = S.visits.filter(v => ids.has(v.match_id));
        dirty = true;
      } else if (now - lastSlow >= SLOW_MS) {
        lastSlow = now;
        [S.t, S.rounds, S.entries, S.boards] = await Promise.all([db.getTournament(tid), db.listRounds(tid), db.listEntriesPublic(tid), db.listBoardsPublic(tid)]);
        dirty = true;
      }
      if (dirty) { index(); onUpdate(); }
    } catch { /* offline – nächster Versuch */ } finally { busy = false; }
  };
  const hidden = () => !!(doc && doc.hidden);
  // nach Turnierende ändert sich kaum noch etwas → nur noch einmal pro Minute nachfragen
  let curMs = 0;
  const wantMs = () => (S.t && S.t.status === 'finished' ? FINISHED_MS : POLL_MS);
  const schedule = () => { clearInterval(timer); curMs = wantMs(); timer = hidden() ? null : setInterval(async () => { await tick(); if (wantMs() !== curMs) schedule(); }, curMs); };
  const onVis = () => { schedule(); if (!hidden()) tick(); };
  if (doc && doc.addEventListener) doc.addEventListener('visibilitychange', onVis);
  schedule();
  return {
    S, tick, mode: 'poll',
    reload: async () => { await loadAll(); mSince = latest(S.matches, 'updated_at'); vSince = latest(S.visits, 'created_at'); onUpdate(); },
    stop: () => { stopped = true; clearInterval(timer); if (doc && doc.removeEventListener) doc.removeEventListener('visibilitychange', onVis); },
  };
}

/* ---------- Ableitungen ---------- */
export const entryName = (S, id) => (S.entries.find(e => e.id === id) || {}).name || '?';
export const roundOf = (S, m) => S.rounds.find(r => r.id === m.round_id) || {};
export const boardNo = (S, id) => (S.boards.find(b => b.id === id) || {}).number;

/** Walk-on-Songs eines Startplatzes */
export function walkons(S, entryId) {
  return S.members.filter(x => x.entry_id === entryId && x.walkon_song).map(x => x.walkon_song);
}

/** Laufender Spielstand eines Spiels aus den Aufnahmen */
export function liveState(S, m) {
  const r = roundOf(S, m);
  const vs = (S.byMatch[m.id] || []).map(v => ({...v}));
  const st = matchState({format: {sets: m.sets_to_win ?? r.sets_to_win ?? 0, legs: m.legs_to_win ?? r.legs_to_win ?? 2},
    startScore: S.t.start_score, out: S.t.out_mode, firstStarter: m.first_starter || 'a', visits: vs});
  const last = side => [...vs].reverse().find(v => v.side === side);
  const avg = side => { const x = vs.filter(v => v.side === side); const d = x.reduce((a, v) => a + v.darts, 0); return d ? x.reduce((a, v) => a + (v.bust ? 0 : v.score), 0) / d * 3 : null; };
  return {st, last, avg, sets: (m.sets_to_win ?? r.sets_to_win ?? 0) > 0};
}

/** Spiele je Scheibe: läuft / aufgerufen */
export function boardsView(S) {
  return S.boards.filter(b => b.active).map(b => ({board: b,
    match: S.matches.find(m => m.board_id === b.id && m.status === 'live') || S.matches.find(m => m.board_id === b.id && m.status === 'queued') || null}));
}

/** Ranglisten je Startplatz */
/** Ranglisten, die der Hallen-Bildschirm ohne eigene Auswahl zeigt */
export const DEFAULT_RANKS = ['average', 'n180', 'finishes'];

/**
 * all = true (Live-Ansicht am Handy): jede Liste mit allen Startplätzen, die schon geworfen haben –
 * auch mit 0; wer beim Average noch unter der Mindestzahl Aufnahmen liegt, steht markiert (low) am Ende.
 * Sonst (TV, Export): die besten 10 mit Wert.
 */
export function rankings(S, {all = false} = {}) {
  const visits = S.visits.map(v => ({...v, entry: v.entry_id, match: v.match_id}));
  const stats = computeStats(visits).filter(s => s.entry);
  const minDarts = 30;   // Average erst ab 10 Aufnahmen werten
  const named = stats.map(s => ({...s, name: entryName(S, s.entry)}));
  // am Handy auch die Startplätze, die noch gar nicht geworfen haben (ohne Werte, „–“)
  if (all) for (const e of S.entries || []) if (!named.some(s => s.entry === e.id)) named.push({entry: e.id, name: entryName(S, e.id), darts: 0});
  const sortBy = (key, desc) => (a, b) => (a[key] == null) - (b[key] == null) || (desc ? b[key] - a[key] : a[key] - b[key]) || a.name.localeCompare(b.name, 'de');
  const top = (key, desc = true, filter = () => true) => {
    if (!all) return named.filter(filter).filter(s => s[key] !== null && s[key] !== 0).sort(sortBy(key, desc)).slice(0, 10);
    const ok = named.filter(filter), rest = named.filter(s => !filter(s)).map(s => ({...s, low: true}));
    return [...ok.sort(sortBy(key, desc)), ...rest.sort(sortBy(key, desc))];
  };
  return {
    average: {title: '3-Dart-Average', unit: '', items: top('average', true, s => s.darts >= minDarts), fmt: x => x.toFixed(2), note: `ab ${minDarts / 3} Aufnahmen`},
    bestMatchAverage: {title: 'Bester Average in einem Spiel', items: top('bestMatchAverage'), fmt: x => x.toFixed(2)},
    first9: {title: 'First-9-Average', items: top('first9', true, s => s.darts >= minDarts), fmt: x => x.toFixed(2)},
    highest: {title: 'Höchste Aufnahme', items: top('highest'), fmt: x => x},
    // einzelne Checkouts – derselbe Spieler darf mehrfach vorkommen
    finishes: {title: 'Höchste Finishes', items: S.visits.filter(v => v.checkout && !v.bust && v.entry_id)
      .map(v => ({entry: v.entry_id, name: entryName(S, v.entry_id), finishes: v.score, at: v.created_at || ''}))
      .sort((a, b) => b.finishes - a.finishes || String(a.at).localeCompare(String(b.at))).slice(0, all ? 50 : 10), fmt: x => x},
    n180: {title: '180er', items: top('n180'), fmt: x => x},
    n140: {title: '140+ Aufnahmen', items: top('n140'), fmt: x => x, note: '140–180, inkl. 180er'},
    n100: {title: '100+ Aufnahmen', items: top('n100'), fmt: x => x, note: '100–180, inkl. 140+ und 180er'},
    bestLeg: {title: 'Bestes Leg (Darts)', items: top('bestLeg', false), fmt: x => x + ' Darts'},
    checkoutRate: {title: 'Checkout-Quote', items: top('checkoutRate'), fmt: x => x.toFixed(1) + ' %'},
  };
}

/** Kennzahlen des ganzen Turniers */
export function totals(S) {
  const vs = S.visits, pts = vs.reduce((a, v) => a + (v.bust ? 0 : v.score), 0), darts = vs.reduce((a, v) => a + v.darts, 0);
  return {visits: vs.length, n180: vs.filter(v => !v.bust && v.score === 180).length, avg: darts ? pts / darts * 3 : 0,
    done: S.matches.filter(m => m.status === 'done').length,
    live: S.matches.filter(m => m.status === 'live').length};
}

/** Platzierungen (Zwischenstand oder Endstand) */
export function standings(S) {
  if (!S.rounds.length) return [];
  const rk = Object.fromEntries(S.rounds.map(r => [r.id, r.key]));
  const bracket = {rounds: S.rounds.map(r => ({key: r.key, bracket: r.bracket, order: r.sort}))};
  const state = {matches: S.matches.map(m => ({a: {entry: m.entry_a}, b: {entry: m.entry_b}, status: m.status, winner: m.winner, loser: m.loser,
    loser_to: m.loser_to_key ? {match: m.loser_to_key} : null, reset_match: m.reset_key, round_key: rk[m.round_id], bracket: m.bracket}))};
  return placements(bracket, state).map(p => ({...p, name: entryName(S, p.entry)}));
}
