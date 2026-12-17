/* =========================================================================
   Turnierbäume: K.O. und Doppel-K.O.
   Reine Logik ohne Oberfläche und ohne Datenbank – dadurch testbar.

   Ein Baum besteht aus Runden und Spielen. Jedes Spiel hat zwei Plätze (a, b).
   Ein Platz ist entweder belegt (entry), ein Freilos (bye) oder noch offen.
   Verknüpfungen sagen, wohin Sieger und Verlierer weiterziehen.
   Die Datenbank (supabase/migrations) setzt dieselben Regeln beim Fortschreiben um.
   ========================================================================= */

export const BYE = null;            // Freilos im Platz: {bye: true}

/** Nächste Zweierpotenz ≥ n */
export function bracketSize(n) { let p = 1; while (p < n) p *= 2; return p; }

/** Standard-Setzreihenfolge: Nr. 1 und 2 treffen frühestens im Finale aufeinander. */
export function seedOrder(size) {
  let order = [1];
  while (order.length < size) {
    const len = order.length * 2;
    order = order.flatMap(s => [s, len + 1 - s]);
  }
  return order;
}

/** Mischt eine Liste (Fisher-Yates). rnd ist austauschbar, damit Tests reproduzierbar sind. */
export function shuffle(list, rnd = Math.random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/**
 * Auslosung: liefert die Startplätze in Setzreihenfolge (Index 0 = Nr. 1).
 * seeded: bereits gesetzte Startplätze in Reihenfolge (dürfen fehlen) – der Rest wird zugelost.
 */
export function drawOrder(entries, seeded = [], rnd = Math.random) {
  const set = new Set(seeded);
  const rest = shuffle(entries.filter(e => !set.has(e)), rnd);
  return [...seeded.filter(e => entries.includes(e)), ...rest];
}

const W = 'W', L = 'L', GF = 'GF', P3 = 'P3';

function roundNameW(matchCount, doubleKo) {
  const pre = doubleKo ? 'WB-' : '';
  if (matchCount === 1) return pre + 'Finale';
  if (matchCount === 2) return pre + 'Halbfinale';
  if (matchCount === 4) return pre + 'Viertelfinale';
  if (matchCount === 8) return pre + 'Achtelfinale';
  return null;
}

/**
 * Erzeugt einen Turnierbaum.
 * @param {object} o
 * @param {'ko'|'double_ko'} o.format
 * @param {string[]} o.entries  Startplatz-IDs in Setzreihenfolge (Ergebnis von drawOrder)
 * @param {boolean} [o.grandFinalReset=true]  Doppel-K.O.: zweites Finale, wenn der Loser-Bracket-Sieger das erste gewinnt
 * @param {boolean} [o.thirdPlace=false]      K.O.: Spiel um Platz 3
 * @returns {{rounds: object[], matches: object[]}}
 */
export function generateBracket({format, entries, grandFinalReset = true, thirdPlace = false}) {
  const n = entries.length;
  const doubleKo = format === 'double_ko';
  if (format !== 'ko' && !doubleKo) throw new Error('Unbekannter Turniermodus: ' + format);
  if (n < 2) throw new Error('Mindestens 2 Startplätze nötig.');
  if (doubleKo && n < 3) throw new Error('Doppel-K.O. braucht mindestens 3 Startplätze.');
  if (new Set(entries).size !== n) throw new Error('Ein Startplatz ist doppelt eingetragen.');

  const P = bracketSize(n), k = Math.log2(P);
  const rounds = [], matches = [], byKey = {};
  let order = 0;
  const addRound = (bracket, no, name) => { const r = {key: bracket + no, bracket, round_no: no, name, order: order++}; rounds.push(r); return r; };
  const addMatch = (round, pos) => {
    const m = {key: `${round.key}-${pos + 1}`, round_key: round.key, bracket: round.bracket, round_no: round.round_no, position: pos + 1,
      a: {}, b: {}, winner_to: null, loser_to: null, reset_match: null, conditional: false};
    matches.push(m); byKey[m.key] = m; return m;
  };
  const link = (from, kind, to, slot) => { from[kind] = {match: to.key, slot}; to[slot].from = {match: from.key, kind}; };

  // ---- Winner-Bracket bzw. einfacher K.O.-Baum
  const wRounds = [];
  for (let r = 1; r <= k; r++) {
    const cnt = P / 2 ** r;
    wRounds.push(addRound(W, r, roundNameW(cnt, doubleKo) || `${doubleKo ? 'WB-' : ''}Runde ${r}`));
  }
  const wm = wRounds.map((rd, i) => Array.from({length: P / 2 ** (i + 1)}, (_, p) => addMatch(rd, p)));
  // Erste Runde belegen: Setzplätze > n sind Freilose
  const so = seedOrder(P);
  wm[0].forEach((m, p) => {
    for (const [slot, seed] of [['a', so[2 * p]], ['b', so[2 * p + 1]]]) {
      m[slot] = seed <= n ? {entry: entries[seed - 1], seed} : {bye: true, seed};
    }
  });
  for (let r = 1; r < k; r++) wm[r - 1].forEach((m, p) => link(m, 'winner_to', wm[r][Math.floor(p / 2)], p % 2 ? 'b' : 'a'));

  if (!doubleKo) {
    if (thirdPlace && k >= 2) {
      const rd = addRound(P3, 1, 'Spiel um Platz 3');
      const m3 = addMatch(rd, 0);
      wm[k - 2].forEach((m, p) => link(m, 'loser_to', m3, p ? 'b' : 'a'));
    }
    applySchedule(rounds, k);
    return {rounds, matches};
  }

  // ---- Loser-Bracket: 2(k-1) Runden
  const lCount = 2 * (k - 1);
  const lm = [];
  for (let r = 1; r <= lCount; r++) {
    const cnt = P / 2 ** (Math.floor((r + 1) / 2) + 1);
    const name = r === lCount ? 'LB-Finale' : `LB-Runde ${r}`;
    const rd = addRound(L, r, name);
    lm.push(Array.from({length: cnt}, (_, p) => addMatch(rd, p)));
  }
  if (k >= 2) {
    // LB-Runde 1: Verlierer der WB-Runde 1 paarweise
    wm[0].forEach((m, p) => link(m, 'loser_to', lm[0][Math.floor(p / 2)], p % 2 ? 'b' : 'a'));
    for (let r = 2; r <= lCount; r++) {
      const cur = lm[r - 1], prev = lm[r - 2];
      if (r % 2 === 0) {
        // Gerade Runde: LB-Sieger (a) gegen Absteiger aus WB-Runde w (b)
        const w = r / 2 + 1, drop = wm[w - 1], m = cur.length;
        prev.forEach((pm, p) => link(pm, 'winner_to', cur[p], 'a'));
        drop.forEach((dm, i) => {
          // Absteiger versetzt einsortieren, damit frühe Revanchen vermieden werden
          const j = m === 1 ? 0 : (w % 2 === 0 ? m - 1 - i : (i + m / 2) % m);
          link(dm, 'loser_to', cur[j], 'b');
        });
      } else {
        prev.forEach((pm, p) => link(pm, 'winner_to', cur[Math.floor(p / 2)], p % 2 ? 'b' : 'a'));
      }
    }
  }

  // ---- Grand Final
  const gfr = addRound(GF, 1, 'Grand Final');
  const gf = addMatch(gfr, 0);
  link(wm[k - 1][0], 'winner_to', gf, 'a');
  if (lCount > 0) link(lm[lCount - 1][0], 'winner_to', gf, 'b');
  else link(wm[k - 1][0], 'loser_to', gf, 'b');
  if (grandFinalReset) {
    const gr = addRound(GF, 2, 'Grand Final (Entscheidung)');
    const g2 = addMatch(gr, 0);
    g2.conditional = true;
    gf.reset_match = g2.key;
  }
  applySchedule(rounds, k);
  return {rounds, matches};
}

/**
 * Spielreihenfolge (sched): Loser-Bracket-Runden werden zwischen die WB-Runden geschoben,
 * sobald ihre Spieler feststehen: W1, W2, L1, L2, W3, L3, L4, W4, … , Grand Final.
 * Wird für die Warteschlange der Scheiben genutzt.
 */
function applySchedule(rounds, k) {
  const seq = ['W1'];
  for (let r = 2; r <= k; r++) seq.push('W' + r, 'L' + (2 * r - 3), 'L' + (2 * r - 2));
  seq.push('P31', 'GF1', 'GF2');
  for (const r of rounds) { const i = seq.indexOf(r.key); r.sched = i < 0 ? 999 : i; }
}

/* -------------------------------------------------------------------------
   Fortschreiben: Ergebnis eintragen, Freilose automatisch auflösen.
   Arbeitet auf einer Kopie und gibt sie zurück (für Vorschau und Tests).
   ------------------------------------------------------------------------- */

const filled = s => !!(s.entry || s.bye);

function place(state, target, entryOrBye) {
  if (!target) return;
  const m = state.byKey[target.match];
  m[target.slot] = entryOrBye ? {...m[target.slot], entry: entryOrBye, bye: false} : {...m[target.slot], entry: null, bye: true};
  tryAutoResolve(state, m);
}

function tryAutoResolve(state, m) {
  if (m.status === 'done' || m.status === 'bye' || m.status === 'skipped') return;
  if (!filled(m.a) || !filled(m.b)) return;
  if (m.a.bye || m.b.bye) {
    // Freilos: kein Spiel; der echte Startplatz (falls vorhanden) zieht weiter
    const winner = m.a.bye ? m.b.entry || null : m.a.entry;
    m.status = 'bye'; m.winner = winner; m.loser = null;
    forward(state, m, winner, null);
  } else {
    m.status = 'ready';
  }
}

function forward(state, m, winner, loser) {
  if (m.reset_match) {
    const g2 = state.byKey[m.reset_match];
    if (winner && winner === m.b.entry) {
      g2.a = {entry: m.a.entry}; g2.b = {entry: m.b.entry}; g2.status = 'ready';
    } else { g2.status = 'skipped'; }
    return;
  }
  place(state, m.winner_to, winner);
  // Verlierer eines Freilos-Spiels gibt es nicht → Freilos weitergeben
  if (m.loser_to) place(state, m.loser_to, loser);
}

/** Startzustand: alle Spiele „wartend“, Freilose der ersten Runde aufgelöst. */
export function initState(bracket) {
  const matches = bracket.matches.map(m => ({...m, a: {...m.a}, b: {...m.b}, status: 'pending', winner: null, loser: null}));
  const state = {matches, byKey: Object.fromEntries(matches.map(m => [m.key, m]))};
  for (const m of matches) tryAutoResolve(state, m);
  return state;
}

/** Ergebnis eines Spiels eintragen (winner = Startplatz-ID). */
export function reportResult(state, key, winner) {
  const m = state.byKey[key];
  if (!m) throw new Error('Spiel nicht gefunden: ' + key);
  if (m.status !== 'ready' && m.status !== 'live') throw new Error(`Spiel ${key} ist nicht spielbereit (${m.status}).`);
  if (winner !== m.a.entry && winner !== m.b.entry) throw new Error('Sieger spielt in diesem Spiel nicht mit.');
  const loser = winner === m.a.entry ? m.b.entry : m.a.entry;
  m.status = 'done'; m.winner = winner; m.loser = loser;
  forward(state, m, winner, loser);
  return state;
}

export const readyMatches = state => state.matches.filter(m => m.status === 'ready');
export const isFinished = state => state.matches.every(m => ['done', 'bye', 'skipped'].includes(m.status));

/**
 * Platzierungen (Endstand oder Zwischenstand): wer später ausscheidet, steht besser.
 * Wer in derselben Runde ausscheidet, teilt sich den Platz. Noch Aktive stehen oben.
 */
export function placements(bracket, state) {
  const order = Object.fromEntries(bracket.rounds.map(r => [r.key, r.order]));
  const finalW = bracket.rounds.filter(r => r.bracket === W).reduce((a, r) => Math.max(a, r.order), 0);
  const value = {};            // je Startplatz: Stufe des Ausscheidens (höher = besser)
  const entries = new Set();
  let champion = null;
  for (const m of state.matches) {
    for (const s of [m.a, m.b]) if (s.entry) entries.add(s.entry);
    if (m.status !== 'done') continue;
    if (m.bracket === P3) { value[m.loser] = finalW - 0.5; value[m.winner] = finalW - 0.25; continue; }
    const playsOn = m.loser_to !== null || (m.reset_match && m.loser === m.a.entry);
    if (!playsOn) value[m.loser] = order[m.round_key];
    const isFinal = (m.bracket === W && order[m.round_key] === finalW && !bracket.rounds.some(r => r.bracket === GF)) || m.bracket === GF;
    if (isFinal && !(m.reset_match && m.winner === m.b.entry)) champion = m.winner;
  }
  const score = e => e === champion ? Infinity : (e in value ? value[e] : Infinity - 1);
  const list = [...entries].map(e => ({entry: e, s: score(e)})).sort((x, y) => y.s - x.s);
  let place = 0, prev = null;
  return list.map((x, i) => { if (x.s !== prev) { place = i + 1; prev = x.s; } return {entry: x.entry, place, out: x.s !== Infinity && x.s !== Infinity - 1}; });
}

/* -------------------------------------------------------------------------
   Formatvorlage: Legs/Sets je Runde. „first to“ = so viele Gewinne braucht man.
   sets = 0 heißt: ohne Sätze, legs gilt fürs ganze Spiel.
   Kann vor und während des Turniers je Runde geändert werden.
   ------------------------------------------------------------------------- */
export function defaultFormats(bracket) {
  const out = {};
  const cnt = {};
  for (const m of bracket.matches) cnt[m.round_key] = (cnt[m.round_key] || 0) + 1;
  const lRounds = bracket.rounds.filter(r => r.bracket === L).length;
  for (const r of bracket.rounds) {
    const c = cnt[r.key];
    let legs;
    if (r.bracket === W) legs = c === 1 ? (bracket.rounds.some(x => x.bracket === GF) ? 3 : 4) : c <= 4 ? 3 : 2;
    else if (r.bracket === L) legs = r.round_no >= lRounds - 1 ? 3 : 2;
    else if (r.bracket === GF) legs = 4;
    else legs = 3; // Spiel um Platz 3
    out[r.key] = {sets: 0, legs};
  }
  return out;
}

/** Lesbare Beschreibung, z. B. „Best of 5 Legs“ oder „Best of 3 Sätze (je Best of 5 Legs)“ */
export function formatLabel({sets, legs}) {
  const bo = x => 2 * x - 1;
  return sets > 0 ? `Best of ${bo(sets)} Sätze (je Best of ${bo(legs)} Legs)` : `Best of ${bo(legs)} Legs`;
}
