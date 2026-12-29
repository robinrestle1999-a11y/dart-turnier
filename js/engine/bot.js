/* =========================================================================
   Virtueller Gegner für das Training.
   Jeder Dart wird einzeln geworfen: Zielpunkt auf der Scheibe + zufällige
   Streuung (Normalverteilung, in Millimetern) → getroffenes Feld.
   Zwei Streuungen je Gegner:
     score   beim Punkten (Rest über 50)
     finish  beim Auschecken (Rest höchstens 50)
   Beide werden aus den Turnierwerten eines Spielers abgeleitet (fitPlayer).
   Reine Logik, ohne Oberfläche.
   ========================================================================= */
import {checkout} from './x01.js';

const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const R = {bull: 6.35, outer: 15.9, t1: 99, t2: 107, d1: 162, d2: 170};   // Radien in mm
export const FINISH_REST = 50;

/** Feld an einem Punkt (mm, Mitte = 0/0, y nach oben) → {n, m, v} */
export function fieldAt(x, y) {
  const r = Math.hypot(x, y);
  if (r <= R.bull) return {n: 25, m: 2, v: 50};
  if (r <= R.outer) return {n: 25, m: 1, v: 25};
  if (r > R.d2) return {n: 0, m: 1, v: 0};
  const deg = (Math.atan2(x, y) * 180 / Math.PI + 360 + 9) % 360;
  const n = ORDER[Math.floor(deg / 18)];
  const m = r >= R.d1 ? 2 : r >= R.t1 && r <= R.t2 ? 3 : 1;
  return {n, m, v: n * m};
}

/** Zielpunkt für ein Feld wie 'T20', 'D16', '5', '25', 'Bull' */
export function aimPoint(label) {
  if (label === 'Bull') return [0, 0];
  if (label === '25') return [0, 11];   // in den Ring, nicht ins Bull
  const m = label[0] === 'T' ? 3 : label[0] === 'D' ? 2 : 1;
  const n = +(m > 1 ? label.slice(1) : label);
  const r = m === 3 ? 103 : m === 2 ? 166 : 134;
  const a = ORDER.indexOf(n) * 18 * Math.PI / 180;
  return [r * Math.sin(a), r * Math.cos(a)];
}

const gauss = rnd => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());

/** Worauf zielt der Gegner? */
export function chooseTarget(rest, left, out = 'double') {
  const route = rest <= 170 ? checkout(rest, left, out) : null;
  if (route) return route[0];
  if (rest <= 62) {
    // In dieser Aufnahme nicht mehr zu checken: ein gutes Restdoppel stellen
    for (const want of [40, 32, 16, 36, 24, 20, 8, 4, 2]) { const d = rest - want; if (d >= 1 && d <= 20) return String(d); }
    return '1';
  }
  return rest - 60 < 2 ? 'T19' : 'T20';
}

const isFinish = (d, out) => out === 'single' ? d.v > 0 : d.m >= 2 && (out === 'master' || d.m === 2);

/**
 * Eine Aufnahme des Gegners.
 * @returns {{darts: {n,m,v}[], score: number, count: number, bust: boolean, checkout: boolean}}
 */
export function throwVisit(rest, skill, out = 'double', rnd = Math.random) {
  const darts = []; let r = rest;
  const minRest = out === 'single' ? 0 : 2;
  for (let left = 3; left > 0; left--) {
    const [x, y] = aimPoint(chooseTarget(r, left, out));
    const s = r <= FINISH_REST ? skill.finish : skill.score;
    const d = fieldAt(x + gauss(rnd) * s, y + gauss(rnd) * s);
    darts.push(d); r -= d.v;
    const score = rest - r;
    if (r === 0 && isFinish(d, out)) return {darts, score, count: darts.length, bust: false, checkout: true};
    if (r <= 0 || r < minRest) return {darts, score, count: 3, bust: true, checkout: false};
  }
  return {darts, score: rest - r, count: 3, bust: false, checkout: false};
}

/* Eichkurven, einmalig simuliert (test/bot_calibrate.mjs), Prüfung in test/bot.test.mjs:
   Streuung in mm → 3-Dart-Average beim Punkten | Checks je Aufnahme bei Rest ≤ 50 (Double-Out) | Average im Duell mit gleich starkem Gegner, 501 Double-Out */
/*CURVE*/
export const CURVE = [
  [6, 118.2, 0.827, 109.3],
  [8, 101.6, 0.696, 93.9],
  [10, 88.2, 0.603, 81],
  [12, 77.7, 0.507, 70.7],
  [14, 68.8, 0.418, 62.2],
  [17, 58.7, 0.327, 52.4],
  [20, 52, 0.243, 45.1],
  [24, 45.9, 0.179, 38.7],
  [28, 42.3, 0.133, 34],
  [33, 39.3, 0.096, 29.3],
  [38, 37.3, 0.073, 25.7],
  [45, 35, 0.053, 21.7],
  [53, 32.8, 0.037, 18.1],
  [62, 30.4, 0.028, 14.9],
  [75, 27.3, 0.02, 11.5],
  [90, 24.6, 0.014, 8.8],
  [110, 20.8, 0.01, 6.5],
];
/*END*/

/** Streuung zu einem Kurvenwert (linear dazwischen; die Kurven fallen mit der Streuung) */
export function sigmaFor(col, value) {
  if (value >= CURVE[0][col]) return CURVE[0][0];
  for (let i = 1; i < CURVE.length; i++) {
    const [a, b] = [CURVE[i - 1], CURVE[i]];
    if (value >= b[col]) return a[0] + (a[col] - value) / (a[col] - b[col]) * (b[0] - a[0]);
  }
  return CURVE[CURVE.length - 1][0];
}
export function curveAt(col, sigma) {
  if (sigma <= CURVE[0][0]) return CURVE[0][col];
  for (let i = 1; i < CURVE.length; i++) {
    const [a, b] = [CURVE[i - 1], CURVE[i]];
    if (sigma <= b[0]) return a[col] + (sigma - a[0]) / (b[0] - a[0]) * (b[col] - a[col]);
  }
  return CURVE[CURVE.length - 1][col];
}

/** Computer-Gegner nach Average */
export const LEVELS = [
  {id: 'l1', name: 'Anfänger', avg: 25}, {id: 'l2', name: 'Gelegenheitsspieler', avg: 35},
  {id: 'l3', name: 'Hobbyspieler', avg: 45}, {id: 'l4', name: 'Vereinsspieler', avg: 55},
  {id: 'l5', name: 'Ligaspieler', avg: 65}, {id: 'l6', name: 'Spitzenspieler', avg: 80}, {id: 'l7', name: 'Profi', avg: 95},
];
export const levelSkill = avg => { const s = sigmaFor(3, avg); return {score: s, finish: s}; };

/** Mindestmenge, damit ein Spieler als Gegner taugt */
export const MIN_SCORING_VISITS = 10;
const MIN_FINISH = 0.06;   // auch schwache Werfer checken im Turnier etwa so oft (Grand Slam 2026)
const PRIOR = 12;   // so viele „gedachte“ Aufnahmen stützen die Checkquote bei wenig Daten

/**
 * Streuungen aus Turnierwerten.
 * p: {scoring_visits, scoring_darts, scoring_points, finish_visits, finishes}
 *   scoring_*  Aufnahmen mit mehr als 170 Rest · finish_* Aufnahmen mit höchstens 50 Rest, nur Double-Out
 */
export function fitPlayer(p) {
  if (!p || !(p.scoring_visits >= MIN_SCORING_VISITS)) return null;
  const score = sigmaFor(1, p.scoring_points / p.scoring_darts * 3);
  const expected = Math.max(MIN_FINISH, curveAt(2, score));
  const rate = ((p.finishes || 0) + PRIOR * expected) / ((p.finish_visits || 0) + PRIOR);
  return {score, finish: sigmaFor(2, rate)};
}

/** Viele Legs simulieren (für Eichung und Tests) */
export function simulate(skill, {legs = 500, start = 501, out = 'double', rnd = Math.random} = {}) {
  const t = {darts: 0, points: 0, sd: 0, sp: 0, fv: 0, fc: 0};
  for (let l = 0; l < legs; l++) {
    let rest = start;
    for (let i = 0; i < 300 && rest > 0; i++) {
      const v = throwVisit(rest, skill, out, rnd), pts = v.bust ? 0 : v.score;
      t.darts += v.count; t.points += pts;
      if (rest > 170) { t.sd += v.count; t.sp += pts; }
      if (rest <= FINISH_REST) { t.fv++; if (v.checkout) t.fc++; }
      rest -= pts;
    }
  }
  return {average: t.points / t.darts * 3, scoring: t.sp / t.sd * 3, finishRate: t.fc / t.fv};
}

/** Average im Duell: Das Leg endet, sobald einer checkt – so entstehen Turnier-Averages */
export function simulateDuel(a, b, {legs = 500, start = 501, out = 'double', rnd = Math.random} = {}) {
  let darts = 0, points = 0, won = 0;
  for (let l = 0; l < legs; l++) {
    const rest = [start, start]; let who = l % 2;
    for (let i = 0; i < 600; i++, who = 1 - who) {
      const v = throwVisit(rest[who], who ? b : a, out, rnd), pts = v.bust ? 0 : v.score;
      if (!who) { darts += v.count; points += pts; }
      rest[who] -= pts;
      if (v.checkout) { if (!who) won++; break; }
    }
  }
  return {average: points / darts * 3, winRate: won / legs};
}

/** Wiederholbarer Zufall (Tests) */
export function seeded(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
