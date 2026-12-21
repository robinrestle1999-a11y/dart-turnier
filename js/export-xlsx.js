/*
 * Excel-Export eines Turniers (Archiv, Auswertung, Hall of Fame).
 * Blätter: Übersicht · Startplätze (mit Statistik) · Spiele · Ranglisten · Aufnahmen
 * Nutzt SheetJS (wird erst beim Export aus dem CDN geladen).
 */
import {computeStats} from './engine/x01.js';
import {rankings, standings} from './live-data.js';
import {matchLabel} from './ui/bracket-view.js';
import {formatLabel} from './engine/bracket.js';

const XLSX_URL = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
function loadXlsx() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  return new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = XLSX_URL;
    s.onload = () => res(window.XLSX); s.onerror = () => rej(new Error('Excel-Baustein konnte nicht geladen werden (Internet nötig).'));
    document.head.appendChild(s);
  });
}

const FORMAT = {double_ko: 'Doppel-K.O.', ko: 'K.O.'};
const OUT = {double: 'Double-Out', master: 'Master-Out', single: 'Single-Out'};
const STATUS = {draft: 'Entwurf', checkin: 'Check-in', running: 'läuft', finished: 'beendet'};
const SOURCE = {counter: 'Counter', admin: 'von Hand', walkover: 'kampflos', bye: 'Freilos'};

export async function exportXlsx(db, tid) {
  const [XLSX, t, entries, rounds, matches, boards, visits, members] = await Promise.all([
    loadXlsx(), db.getTournament(tid), db.listEntries(tid), db.listRounds(tid), db.listMatches(tid), db.listBoards(tid), db.listVisits(tid),
    db.entryMembers(tid).catch(() => [])]);
  const S = {t, entries, rounds, matches, boards, visits, members, byMatch: {}};
  const nm = id => (entries.find(e => e.id === id) || {}).name || '';
  const rmap = Object.fromEntries(rounds.map(r => [r.id, r]));
  const bno = id => (boards.find(b => b.id === id) || {}).number || '';
  const sets = m => (m.sets_to_win ?? rmap[m.round_id]?.sets_to_win ?? 0) > 0;
  const time = iso => iso ? new Date(iso).toLocaleString('de-DE', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'}) : '';

  const played = matches.filter(m => m.status === 'done');
  const place = Object.fromEntries(standings(S).map(p => [p.entry, p.place]));
  const stats = Object.fromEntries(computeStats(visits.map(v => ({...v, entry: v.entry_id, match: v.match_id}))).map(s => [s.entry, s]));
  const membersOf = id => members.filter(x => x.entry_id === id).map(x => x.player_name + (x.nickname ? ` „${x.nickname}“` : '')).join(', ');

  /* Übersicht */
  const overview = [
    ['Turnier', t.name], ['Datum', t.event_date || ''], ['Modus', FORMAT[t.format] || t.format], ['Startpunkte', t.start_score],
    ['Check-out', OUT[t.out_mode] || t.out_mode], ['Status', STATUS[t.status] || t.status], ['Turnier-ID', t.code],
    ['Startplätze', entries.filter(e => !e.withdrawn).length], ['Gespielte Spiele', played.length], ['Aufnahmen', visits.length],
    ['180er gesamt', visits.filter(v => !v.bust && v.score === 180).length], ['Exportiert am', new Date().toLocaleString('de-DE')],
    [], ['Platz', 'Startplatz'],
    ...Object.entries(place).sort((a, b) => a[1] - b[1]).map(([id, p]) => [p, nm(id)]),
  ];

  /* Startplätze mit Statistik */
  const record = id => {
    const ms = played.filter(m => m.entry_a === id || m.entry_b === id);
    const w = ms.filter(m => m.winner === id).length;
    let lf = 0, la = 0;
    for (const m of ms) { const a = m.entry_a === id; lf += a ? m.legs_total_a : m.legs_total_b; la += a ? m.legs_total_b : m.legs_total_a; }
    return {n: ms.length, w, l: ms.length - w, lf, la};
  };
  const entryRows = [['Platz', 'Startplatz', 'Art', 'Mitglieder', 'Setzplatz', 'Spiele', 'Siege', 'Niederlagen', 'Legs gewonnen', 'Legs verloren',
    '3-Dart-Average', 'First-9-Average', 'Höchste Aufnahme', 'Höchstes Finish', '180er', '140+', '100+', 'Bestes Leg (Darts)', 'Checkout-Quote %', 'Darts geworfen']];
  for (const e of [...entries].sort((a, b) => (place[a.id] || 999) - (place[b.id] || 999) || a.name.localeCompare(b.name))) {
    const s = stats[e.id] || {}, r = record(e.id);
    entryRows.push([place[e.id] || '', e.name, e.kind === 'team' ? 'Team' : 'Einzel', membersOf(e.id), e.seed || '', r.n, r.w, r.l, r.lf, r.la,
      s.average || '', s.first9 || '', s.highest || '', s.highestFinish || '', s.n180 || 0, s.n140 || 0, s.n100 || 0, s.bestLeg || '',
      s.checkoutRate ?? '', s.darts || 0]);
  }

  /* Spiele */
  const matchRows = [['Runde', 'Spiel', 'Format', 'Startplatz A', 'Startplatz B', 'Sets A', 'Sets B', 'Legs A', 'Legs B', 'Sieger', 'Art', 'Scheibe', 'Beendet']];
  const order = m => (rmap[m.round_id]?.sched ?? 0) * 1000 + m.position;
  for (const m of [...matches].filter(m => m.status === 'done').sort((a, b) => order(a) - order(b))) {
    const r = rmap[m.round_id] || {};
    matchRows.push([r.name || '', matchLabel(m.key), formatLabel({sets: m.sets_to_win ?? r.sets_to_win, legs: m.legs_to_win ?? r.legs_to_win}),
      nm(m.entry_a), nm(m.entry_b), sets(m) ? m.sets_a : '', sets(m) ? m.sets_b : '', m.legs_total_a, m.legs_total_b,
      nm(m.winner), SOURCE[m.result_source] || m.result_source || '', bno(m.board_id), time(m.finished_at)]);
  }

  /* Ranglisten */
  S.visits = visits;
  const R = rankings(S), rankRows = [];
  for (const k of ['average', 'first9', 'bestMatchAverage', 'highest', 'finishes', 'n180', 'n140', 'n100', 'bestLeg', 'checkoutRate']) {
    const c = R[k]; if (!c) continue;
    rankRows.push([c.title + (c.note ? ` (${c.note})` : '')]);
    c.items.forEach((x, i) => rankRows.push([i + 1, x.name, c.fmt(x[k])]));
    if (!c.items.length) rankRows.push(['', 'noch keine Werte']);
    rankRows.push([]);
  }

  /* Aufnahmen (Rohdaten) */
  const mk = Object.fromEntries(matches.map(m => [m.id, m]));
  const visitRows = [['Spiel', 'Set', 'Leg', 'Aufnahme', 'Startplatz', 'Punkte', 'Darts', 'Überworfen', 'Checkout', 'Zeit']];
  for (const v of [...visits].sort((a, b) => (a.match_id + String(a.seq_no).padStart(6, '0')).localeCompare(b.match_id + String(b.seq_no).padStart(6, '0')))) {
    visitRows.push([matchLabel(mk[v.match_id]?.key), v.set_no, v.leg_no, v.visit_no, nm(v.entry_id), v.bust ? 0 : v.score, v.darts,
      v.bust ? 'ja' : '', v.checkout ? 'ja' : '', time(v.created_at)]);
  }

  const wb = XLSX.utils.book_new();
  const add = (rows, name, widths) => {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    if (widths) ws['!cols'] = widths.map(w => ({wch: w}));
    XLSX.utils.book_append_sheet(wb, ws, name);
  };
  add(overview, 'Übersicht', [18, 34]);
  add(entryRows, 'Startplätze', [6, 26, 8, 40, 9, 7, 6, 11, 13, 12, 14, 15, 16, 14, 6, 6, 6, 16, 15, 13]);
  add(matchRows, 'Spiele', [18, 13, 30, 24, 24, 7, 7, 7, 7, 24, 10, 8, 13]);
  add(rankRows, 'Ranglisten', [34, 26, 12]);
  add(visitRows, 'Aufnahmen', [12, 5, 5, 9, 24, 7, 6, 11, 9, 13]);
  const safe = t.name.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'Turnier';
  XLSX.writeFile(wb, `${safe} ${new Date().toLocaleDateString('de-DE').replace(/\./g, '-')}.xlsx`);
}
