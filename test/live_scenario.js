// Baut ein halb gespieltes Turnier in der Attrappe auf und lädt danach die gewünschte Seite (live/tv).
import {generateBracket, drawOrder, defaultFormats} from '../js/engine/bracket.js';
const db = window.__DART_DB__;
const TID = 'T1';
const qp0 = new URLSearchParams(location.search), EMPTY = !!qp0.get('empty');
// &big=1 → 24 Startplätze, 8 Scheiben, viele Spiele gleichzeitig (Scheibenwand & Co.)
const BIG = !!qp0.get('big');
const names = BIG ? ['Thomas Weber', 'Lukas Maier', 'Sabine Kohler', 'Jan Fischer', 'Markus Hahn', 'Andreas Bauer', 'Florian Roth', 'Julia Schmid', 'Peter Graf', 'Stefan Wolf', 'Tim Becker', 'Michael Klein', 'Daniel Huber', 'Christina Lang', 'Kevin Brandt', 'Nina Vogel', 'Ralf Zimmer', 'Oliver Kraus', 'Sven Ott', 'Heike Mayer', 'Bernd Sauter', 'Paula Engel', 'Uwe Brenner']
  : ['Anna', 'Ben', 'Chris', 'Dani', 'Emil', 'Fritz', 'Gabi', 'Hans', 'Ines', 'Jonas', 'Kai'];
await db.saveTournament({id: TID, name: 'Vereins-Dartturnier 2026', event_date: '2026-12-28'});
const entries = [];
for (const n of names) { const p = await db.savePlayer({name: n, walkon_song: n === 'Anna' ? 'Sweet Caroline' : ''}); entries.push(await db.saveEntry({tournament_id: TID, kind: 'single', name: n, checked_in: true}, [p.id])); }
entries.push(await db.saveEntry({tournament_id: TID, kind: 'team', name: 'Die Doppelpacker', checked_in: true}, []));
db._addMember({tid: TID, entry_id: entries[0].id, player_name: 'Anna', walkon_song: 'Sweet Caroline'});
for (let i = 1; i <= (BIG ? 8 : 4); i++) await db.addBoard(TID, i);
if (!EMPTY) {
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const b = generateBracket({format: 'double_ko', entries: drawOrder(entries.map(e => e.id), [], rnd)});
await db.createBracket(TID, b, defaultFormats(b));
await db.startTournament(TID);
const uid = () => crypto.randomUUID();
// Leg: Sieger braucht 5 Aufnahmen (100,100,100,140,61), Verlierer 4×60 (+ eine 180 für die Statistik)
function leg(mid, ea, eb, winner, setNo, legNo, seq, ws) {
  const out = []; const W = winner, Lz = winner === 'a' ? 'b' : 'a';
  const wv = [100, 100, 100, 140, 61], lv = [60, 180, 60, 60];
  for (let i = 0; i < 5; i++) {
    out.push({id: uid(), tournament_id: TID, match_id: mid, entry_id: W === 'a' ? ea : eb, side: W, seq_no: seq.n++, set_no: setNo, leg_no: legNo, visit_no: i + 1, score: wv[i], darts: i === 4 ? 2 : 3, bust: false, checkout: i === 4});
    if (i < 4) out.push({id: uid(), tournament_id: TID, match_id: mid, entry_id: Lz === 'a' ? ea : eb, side: Lz, seq_no: seq.n++, set_no: setNo, leg_no: legNo, visit_no: i + 1, score: lv[(i + ws) % 4], darts: 3, bust: false, checkout: false});
  }
  return out;
}
for (let k = 0; k < 7; k++) {
  const ms = (await db.listMatches(TID)).filter(m => m.status === 'queued');
  const m = ms[0]; if (!m) break;
  const r = (await db.listRounds(TID)).find(x => x.id === m.round_id);
  const need = r.legs_to_win, seq = {n: 1};
  const vs = []; for (let l = 1; l <= need; l++) vs.push(...leg(m.id, m.entry_a, m.entry_b, 'a', 1, l, seq, k));
  db._addVisits(vs);
  await db.setResult(m.id, 'a', 0, 0, need, 0, false);
}
// ein laufendes Spiel mitten im zweiten Leg
const live = (await db.listMatches(TID)).find(m => m.status === 'queued');
db._setLive(live.id, 'a');
const seq = {n: 1};
const v = leg(live.id, live.entry_a, live.entry_b, 'b', 1, 1, seq, 1);
v.push({id: uid(), tournament_id: TID, match_id: live.id, entry_id: live.entry_a, side: 'b' === 'a' ? 'b' : 'a', seq_no: seq.n++, set_no: 1, leg_no: 2, visit_no: 1, score: 180, darts: 3, bust: false, checkout: false});
v[v.length - 1].side = 'b'; v[v.length - 1].entry_id = live.entry_b;
v.push({id: uid(), tournament_id: TID, match_id: live.id, entry_id: live.entry_a, side: 'a', seq_no: seq.n++, set_no: 1, leg_no: 2, visit_no: 1, score: 140, darts: 3, bust: false, checkout: false});
db._addVisits(v);
window.__LIVE_MATCH__ = live;
if (BIG) {
  // weitere Spiele laufen mit unterschiedlichen Restständen; eins bleibt aufgerufen
  const pat = [[100, 60, 140, 85], [41, 81, 45], [180, 100, 140, 60], [26, 45], [60, 57, 100, 121, 45], [140, 140, 100]];
  const q = (await db.listMatches(TID)).filter(m => m.status === 'queued');
  q.slice(0, q.length - 1).forEach((m, i) => {
    db._setLive(m.id, i % 2 ? 'b' : 'a');
    const sq = {n: 1}, xs = pat[i % pat.length], vs = [];
    xs.forEach((sc, j) => { const side = (j % 2 === 0) === !(i % 2) ? 'a' : 'b'; vs.push({id: uid(), tournament_id: TID, match_id: m.id, entry_id: m['entry_' + side], side, seq_no: sq.n++, set_no: 1, leg_no: 1, visit_no: Math.floor(j / 2) + 1, score: sc, darts: 3, bust: false, checkout: false, created_at: new Date().toISOString()}); });
    db._addVisits(vs);
  });
}
}
const qp = new URLSearchParams(location.search);
if (qp.get('theme') || qp.get('brand')) await db.saveTournament({id: TID, theme: {palette: qp.get('theme') || 'klassik', ...(qp.get('brand') ? {brand: '#' + qp.get('brand')} : {}), ...(qp.get('logo') ? {logo: 'v1'} : {})}});
if (qp.get('logo')) {
  const c = document.createElement('canvas'); c.width = 240; c.height = 120; const g = c.getContext('2d');
  g.fillStyle = '#C62D3A'; g.beginPath(); g.moveTo(10, 10); g.lineTo(230, 10); g.lineTo(230, 70); g.quadraticCurveTo(120, 125, 10, 70); g.closePath(); g.fill();
  g.fillStyle = '#fff'; g.font = 'bold 44px sans-serif'; g.textAlign = 'center'; g.fillText('FCV 1926', 120, 58);
  await db.saveLogo(TID, c.toDataURL('image/png'));
}
// &flow=boards:3,ranks:4 → Turnierbetrieb mit genau dieser Abfolge (Sekunden je Ansicht)
if (qp.get('flow')) await db.saveTournament({id: TID, screen: {mode: 'auto', flow: qp.get('flow').split(',').map(x => { const [k, sec] = x.split(':'); return {k, on: true, sec: +sec}; })}});
// &prestart=1 → Baum steht, Turnier aber noch nicht gestartet (Status checkin)
if (qp.get('prestart')) await db.saveTournament({id: TID, status: 'checkin'});
if (qp.get('msg')) await db.saveTournament({id: TID, screen: {mode: 'message', text: qp.get('msg')}});
const page = qp.get('page') || 'live';
document.body.className = page === 'tv' ? 'tv-page' : 'live-page';
await import(`../js/${page}.js`);
