import {test} from 'node:test';
import assert from 'node:assert/strict';
import {packVisits, sideVisits, aggregate} from '../js/training-stats.js';
const V = (side, score, leg_no, x = {}) => ({side, score, leg_no, darts: 3, bust: false, checkout: false, ...x});
const vs = [V('a', 180, 1), V('b', 60, 1), V('a', 81, 1), V('b', 60, 1), V('a', 20, 1, {bust: true}), V('b', 60, 1), V('a', 40, 1, {checkout: true, darts: 2}), V('b', 100, 2), V('a', 45, 2)];
const g = {at: 1, opp: 'X', start: 301, out: 'double', la: 1, lb: 0, won: true, avg: 74.1, darts: 14, points: 346, finish: 40, v: packVisits(vs)};
test('Aufnahmen: Rest und Zählung je Leg bleiben erhalten', () => {
  assert.deepEqual(sideVisits(g, 'a').map(v => [v.leg_no, v.visit_no, v.rest_before]), [[1, 1, 301], [1, 2, 121], [1, 3, 40], [1, 4, 40], [2, 1, 301]]);
});
test('Auswertung: alte Spiele zählen nur bei den Grundwerten', () => {
  const old = {at: 0, opp: 'Y', start: 501, out: 'double', la: 0, lb: 2, won: false, avg: 30, darts: 100, points: 1000, finish: 0};
  const s = aggregate([g, old]);
  assert.equal(s.games, 2); assert.equal(s.detailed, 1); assert.equal(s.won, 1); assert.equal(s.finish, 40);
  assert.ok(Math.abs(s.average - 1346 / 114 * 3) < 1e-9);
  assert.equal(s.detail.finishVisits, 2); assert.equal(s.detail.finishRate, 50); assert.equal(s.scoringVisits, 2);
  assert.equal(s.bands.reduce((a, b) => a + b.n, 0), 2);
  assert.equal(s.opponents.find(o => o.name === 'Y').oppAvg, null); assert.equal(aggregate([]).detail, null);
});
