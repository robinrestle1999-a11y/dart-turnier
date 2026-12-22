/* =========================================================================
   X01-Regeln (501, 301 …): Aufnahme prüfen, Bust, Checkout-Wege,
   Spielstand eines Matches aus der Liste der Aufnahmen.
   Reine Logik, ohne Oberfläche – wird vom Counter und von Tests genutzt.
   ========================================================================= */

/** Mit drei Darts nicht erreichbare Aufnahmen */
export const IMPOSSIBLE_VISITS = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);

export function isValidVisitScore(s) {
  return Number.isInteger(s) && s >= 0 && s <= 180 && !IMPOSSIBLE_VISITS.has(s);
}

/* ---------- Einzelne Darts ---------- */
const SEGMENTS = [];
for (let n = 1; n <= 20; n++) {
  SEGMENTS.push({label: String(n), value: n, mult: 1});
  SEGMENTS.push({label: 'D' + n, value: 2 * n, mult: 2});
  SEGMENTS.push({label: 'T' + n, value: 3 * n, mult: 3});
}
SEGMENTS.push({label: '25', value: 25, mult: 1});
SEGMENTS.push({label: 'Bull', value: 50, mult: 2});

// Bevorzugte Doppel zum Auschecken (lassen sich bei Fehlwurf gut halbieren)
const DOUBLE_PREF = ['D20', 'D16', 'D8', 'D18', 'D12', 'D10', 'D4', 'D14', 'D6', 'D2', 'D19', 'D17', 'D15', 'D13', 'D11', 'D9', 'D7', 'D5', 'D3', 'D1', 'Bull'];
// Bevorzugte Vorbereitungs-Darts
const SETUP_PREF = ['T20', 'T19', 'T18', 'T17', 'T16', 'T15', '20', '19', '18', '17', '16', '15', '14', '13', '12', '11', '10', '9', '8', '7', '6', '5', '4', '3', '2', '1', 'T14', 'T13', 'T12', 'T11', 'T10', '25', 'Bull'];
const rank = (list, label) => { const i = list.indexOf(label); return i < 0 ? 99 : i; };

const finishers = out => SEGMENTS.filter(s => out === 'single' ? true : out === 'master' ? s.mult >= 2 : s.mult === 2);

const cache = {};
/**
 * Bester Checkout-Weg für einen Rest. Liefert z. B. ['T20','T20','Bull'] oder null.
 * @param {number} rest
 * @param {number} [darts=3]  verbleibende Darts in dieser Aufnahme
 * @param {'double'|'single'|'master'} [out='double']
 */
export function checkout(rest, darts = 3, out = 'double') {
  const key = `${out}:${darts}:${rest}`;
  if (key in cache) return cache[key];
  let best = null, bestCost = Infinity;
  const fin = finishers(out);
  const cost = route => {
    const last = route[route.length - 1];
    let c = route.length * 1000 + rank(DOUBLE_PREF, last.label) * 3;
    route.slice(0, -1).forEach((d, i) => { c += rank(SETUP_PREF, d.label) * (i === 0 ? 2 : 1); });  // erster Dart zählt doppelt → T20 zuerst
    return c;
  };
  const consider = route => { const c = cost(route); if (c < bestCost) { bestCost = c; best = route; } };
  for (const f of fin) if (f.value === rest) consider([f]);
  if (darts >= 2 && !best) for (const a of SEGMENTS) for (const f of fin) if (a.value + f.value === rest) consider([a, f]);
  if (darts >= 3 && !best) for (const a of SEGMENTS) for (const b of SEGMENTS) for (const f of fin) if (a.value + b.value + f.value === rest) consider([a, b, f]);
  return (cache[key] = best ? best.map(d => d.label) : null);
}

/** Kleinste Dartzahl, mit der der Rest gecheckt werden kann (1–3), sonst null */
export function minDartsToFinish(rest, out = 'double') {
  for (const d of [1, 2, 3]) { const r = checkout(rest, d, out); if (r && r.length <= d) return r.length; }
  return null;
}

/**
 * Wendet eine Aufnahme (Summe) auf einen Rest an.
 * @returns {{bust: boolean, checkout: boolean, remaining: number, invalid?: string}}
 */
export function applyVisit(rest, score, out = 'double') {
  if (!isValidVisitScore(score)) return {bust: false, checkout: false, remaining: rest, invalid: 'Diese Punktzahl ist mit drei Darts nicht möglich.'};
  const after = rest - score;
  const minRest = out === 'single' ? 0 : 2;
  if (after === 0) {
    if (minDartsToFinish(rest, out) === null) return {bust: false, checkout: false, remaining: rest, invalid: `${rest} lässt sich nicht auschecken.`};
    return {bust: false, checkout: true, remaining: 0};
  }
  if (after < 0 || after < minRest) return {bust: true, checkout: false, remaining: rest};
  return {bust: false, checkout: false, remaining: after};
}

/* =========================================================================
   Spielstand eines Matches
   format: {sets, legs}  – „first to“. sets = 0: ohne Sätze.
   visits: [{side: 'a'|'b', score, darts, bust, checkout}] in Wurfreihenfolge
   firstStarter: 'a'|'b' – wer im ersten Leg anwirft
   Anwurf wechselt je Leg; mit Sätzen beginnt jeder Satz mit dem jeweils anderen.
   ========================================================================= */
export function matchState({format, startScore = 501, out = 'double', firstStarter = 'a', visits = []}) {
  const other = s => s === 'a' ? 'b' : 'a';
  const st = {
    sets: {a: 0, b: 0}, legs: {a: 0, b: 0},           // legs = im aktuellen Satz (bzw. im Spiel ohne Sätze)
    setNo: 1, legNo: 1, legInSet: 1,
    rest: {a: startScore, b: startScore},
    starter: firstStarter, setStarter: firstStarter, toThrow: firstStarter,
    winner: null, legHistory: [], visitNo: {a: 0, b: 0},
  };
  const legsToWin = format.legs, setsToWin = format.sets;
  for (const v of visits) {
    if (st.winner) break;
    st.visitNo[v.side]++;
    if (!v.bust) st.rest[v.side] -= v.score;
    if (v.checkout) {
      st.legHistory.push({set: st.setNo, leg: st.legNo, winner: v.side, starter: st.starter});
      st.legs[v.side]++;
      if (setsToWin > 0) {
        if (st.legs[v.side] >= legsToWin) {
          st.sets[v.side]++;
          if (st.sets[v.side] >= setsToWin) { st.winner = v.side; break; }
          st.legs = {a: 0, b: 0}; st.setNo++; st.legInSet = 0;
          st.setStarter = other(st.setStarter); st.starter = other(st.setStarter);   // wird unten gewechselt
        }
      } else if (st.legs[v.side] >= legsToWin) { st.winner = v.side; break; }
      st.legNo++; st.legInSet++;
      st.starter = other(st.starter);
      st.rest = {a: startScore, b: startScore};
      st.visitNo = {a: 0, b: 0};
      st.toThrow = st.starter;
    } else {
      st.toThrow = other(v.side);
    }
  }
  st.checkoutHint = side => (st.rest[side] <= 170 ? checkout(st.rest[side], 3, out) : null);
  return st;
}

/* =========================================================================
   Statistik je Startplatz aus Aufnahmen
   visits: [{entry, match, set_no, leg_no, visit_no, score, darts, bust, checkout, darts_on_double?}]
   ========================================================================= */
export function computeStats(visits) {
  const by = {};
  const S = e => (by[e] ||= {entry: e, darts: 0, points: 0, f9darts: 0, f9points: 0, n180: 0, n140: 0, n100: 0, highest: 0, highestFinish: 0,
    legsWon: 0, bestLeg: null, doubleDarts: 0, matches: new Set(), matchAvg: {}});
  const legDarts = {};
  for (const v of visits) {
    const s = S(v.entry), pts = v.bust ? 0 : v.score;
    s.darts += v.darts; s.points += pts; s.matches.add(v.match);
    (s.matchAvg[v.match] ||= {d: 0, p: 0}); s.matchAvg[v.match].d += v.darts; s.matchAvg[v.match].p += pts;
    if (v.visit_no <= 3) { s.f9darts += v.darts; s.f9points += pts; }
    // 140+ und 100+ zählen kumulativ (wie in Dart-Apps üblich): eine 180 zählt auch als 140+ und 100+
    if (pts === 180) s.n180++;
    if (pts >= 140) s.n140++;
    if (pts >= 100) s.n100++;
    if (pts > s.highest) s.highest = pts;
    const lk = `${v.entry}|${v.match}|${v.set_no}|${v.leg_no}`;
    legDarts[lk] = (legDarts[lk] || 0) + v.darts;
    if (v.darts_on_double) s.doubleDarts += v.darts_on_double;
    if (v.checkout) {
      s.legsWon++;
      if (pts > s.highestFinish) s.highestFinish = pts;
      if (s.bestLeg === null || legDarts[lk] < s.bestLeg) s.bestLeg = legDarts[lk];
    }
  }
  const r1 = x => Math.round(x * 100) / 100;
  return Object.values(by).map(s => ({
    entry: s.entry, darts: s.darts, matches: s.matches.size,
    average: s.darts ? r1(s.points / s.darts * 3) : 0,
    first9: s.f9darts ? r1(s.f9points / s.f9darts * 3) : 0,
    bestMatchAverage: Math.max(0, ...Object.values(s.matchAvg).map(m => m.d ? r1(m.p / m.d * 3) : 0)),
    n180: s.n180, n140: s.n140, n100: s.n100, highest: s.highest, highestFinish: s.highestFinish,
    legsWon: s.legsWon, bestLeg: s.bestLeg,
    checkoutRate: s.doubleDarts ? r1(s.legsWon / s.doubleDarts * 100) : null,
  }));
}
