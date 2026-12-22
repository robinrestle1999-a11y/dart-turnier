import test from 'node:test';
import assert from 'node:assert/strict';
import {summarize} from '../js/ui/match-summary.js';

const m = {entry_a: 'A', entry_b: 'B', winner: 'A', status: 'done', legs_to_win: 2};
const v = (seq, side, score, extra = {}) => ({id: 'v' + seq, seq_no: seq, side, score, darts: 3, bust: false, checkout: false, set_no: 1, leg_no: 1, visit_no: Math.ceil(seq / 2), ...extra});

test('Spielzusammenfassung: Average, 180er, Finish, bestes Leg je Seite', () => {
  const visits = [
    v(1, 'a', 180), v(2, 'b', 60), v(3, 'a', 140), v(4, 'b', 100), v(5, 'a', 141, {checkout: true, darts: 3, darts_on_double: 1}),
    v(6, 'b', 45, {leg_no: 2, visit_no: 1}), v(7, 'a', 26, {leg_no: 2, visit_no: 1}),
  ];
  const s = summarize(m, visits);
  assert.equal(s.a.n180, 1);
  assert.equal(s.a.n140, 3);                       // 140+ inkl. 180er
  assert.equal(s.a.n100, 3);
  assert.equal(s.a.highestFinish, 141);
  assert.equal(s.a.bestLeg, 9);
  assert.equal(s.b.n100, 1);
  assert.equal(s.a.average, Math.round((180 + 140 + 141 + 26) / 12 * 3 * 100) / 100);
  assert.equal(s.legs.length, 2);
  assert.equal(s.legs[0].winner, 'a');
  assert.equal(s.legs[1].winner, null);
  assert.ok(s.askedDoubles);
});

test('ohne Wurfdaten (von Hand eingetragen)', () => {
  const s = summarize({...m, result_source: 'admin'}, []);
  assert.equal(s.hasData, false);
});
