import test from 'node:test';
import assert from 'node:assert/strict';
import {checkout, minDartsToFinish, applyVisit, isValidVisitScore, matchState, computeStats} from '../js/engine/x01.js';

const val = l => l === 'Bull' ? 50 : l === '25' ? 25 : l[0] === 'D' ? 2 * +l.slice(1) : l[0] === 'T' ? 3 * +l.slice(1) : +l;

test('Checkout-Wege 2–170 (Double-Out) sind korrekt', () => {
  const none = new Set([169, 168, 166, 165, 163, 162, 159]);
  for (let r = 2; r <= 170; r++) {
    const w = checkout(r);
    if (none.has(r)) { assert.equal(w, null, `${r} hat keinen Weg`); continue; }
    assert.ok(w, `${r} hat einen Weg`);
    assert.equal(w.map(val).reduce((a, b) => a + b, 0), r, `${r}: Summe stimmt (${w})`);
    const last = w[w.length - 1];
    assert.ok(last === 'Bull' || last[0] === 'D', `${r}: endet auf Doppel (${w})`);
  }
  assert.equal(checkout(171), null);
});

test('Bekannte Checkouts', () => {
  assert.deepEqual(checkout(170), ['T20', 'T20', 'Bull']);
  assert.deepEqual(checkout(167), ['T20', 'T19', 'Bull']);
  assert.deepEqual(checkout(160), ['T20', 'T20', 'D20']);
  assert.deepEqual(checkout(100), ['T20', 'D20']);
  assert.deepEqual(checkout(40), ['D20']);
  assert.deepEqual(checkout(32), ['D16']);
  assert.deepEqual(checkout(50), ['Bull']);
  assert.equal(checkout(100, 1), null, 'mit 1 Dart nicht möglich');
  assert.equal(minDartsToFinish(100), 2);
  assert.equal(minDartsToFinish(170), 3);
});

test('Aufnahmen prüfen', () => {
  assert.ok(isValidVisitScore(180)); assert.ok(isValidVisitScore(0));
  assert.ok(!isValidVisitScore(179)); assert.ok(!isValidVisitScore(181)); assert.ok(!isValidVisitScore(-1));
  assert.deepEqual(applyVisit(501, 180), {bust: false, checkout: false, remaining: 321});
  assert.equal(applyVisit(40, 41).bust, true, 'überworfen');
  assert.equal(applyVisit(40, 39).bust, true, 'Rest 1 bei Double-Out');
  assert.equal(applyVisit(40, 39, 'single').bust, false);
  assert.equal(applyVisit(40, 40).checkout, true);
  assert.ok(applyVisit(169, 169).invalid, '169 nicht auscheckbar');
  assert.ok(applyVisit(300, 179).invalid);
});

test('Spielstand ohne Sätze, Anwurf wechselt je Leg', () => {
  const v = [];
  // Leg 1: a wirft an und gewinnt
  v.push({side: 'a', score: 60, darts: 3}, {side: 'b', score: 60, darts: 3}, {side: 'a', score: 441, darts: 3, checkout: true});
  let st = matchState({format: {sets: 0, legs: 2}, startScore: 501, firstStarter: 'a', visits: [{side: 'a', score: 501, darts: 9, checkout: true}]});
  assert.equal(st.legs.a, 1); assert.equal(st.starter, 'b'); assert.equal(st.toThrow, 'b'); assert.equal(st.rest.a, 501);
  st = matchState({format: {sets: 0, legs: 2}, firstStarter: 'a', visits: [
    {side: 'a', score: 501, darts: 9, checkout: true},
    {side: 'b', score: 100, darts: 3}, {side: 'a', score: 501, darts: 9, checkout: true}]});
  assert.equal(st.winner, 'a');
});

test('Spielstand mit Sätzen', () => {
  const win = side => ({side, score: 301, darts: 6, checkout: true});
  // first to 2 Sätze, Satz first to 2 Legs; a gewinnt Satz 1 (2:0)
  const st = matchState({format: {sets: 2, legs: 2}, startScore: 301, firstStarter: 'a', visits: [win('a'), win('a')]});
  assert.deepEqual(st.sets, {a: 1, b: 0}); assert.deepEqual(st.legs, {a: 0, b: 0});
  assert.equal(st.setNo, 2); assert.equal(st.starter, 'b', 'Satz 2 beginnt der andere');
  const st2 = matchState({format: {sets: 2, legs: 2}, startScore: 301, firstStarter: 'a', visits: [win('a'), win('a'), win('b'), win('a'), win('a')]});
  assert.equal(st2.winner, 'a');
});

test('Bust zählt Darts, aber keine Punkte', () => {
  const st = matchState({format: {sets: 0, legs: 1}, startScore: 501, visits: [{side: 'a', score: 100, darts: 3, bust: true}]});
  assert.equal(st.rest.a, 501);
});

test('Statistik', () => {
  const v = [
    {entry: 'A', match: 'm1', set_no: 1, leg_no: 1, visit_no: 1, score: 180, darts: 3},
    {entry: 'A', match: 'm1', set_no: 1, leg_no: 1, visit_no: 2, score: 140, darts: 3},
    {entry: 'A', match: 'm1', set_no: 1, leg_no: 1, visit_no: 3, score: 100, darts: 3, bust: false},
    {entry: 'A', match: 'm1', set_no: 1, leg_no: 1, visit_no: 4, score: 81, darts: 2, checkout: true},
    {entry: 'B', match: 'm1', set_no: 1, leg_no: 1, visit_no: 1, score: 26, darts: 3},
    {entry: 'B', match: 'm1', set_no: 1, leg_no: 1, visit_no: 2, score: 60, darts: 3, bust: true},
  ];
  const s = Object.fromEntries(computeStats(v).map(x => [x.entry, x]));
  assert.equal(s.A.average, Math.round(501 / 11 * 3 * 100) / 100);
  assert.equal(s.A.first9, 140);
  assert.equal(s.A.n180, 1); assert.equal(s.A.n140, 2); assert.equal(s.A.n100, 3);   // kumulativ: 180 zählt auch als 140+ und 100+
  assert.equal(s.A.highestFinish, 81); assert.equal(s.A.bestLeg, 11); assert.equal(s.A.legsWon, 1);
  assert.equal(s.B.average, 13); assert.equal(s.B.highest, 26);
});
