import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fieldAt, aimPoint, chooseTarget, throwVisit, fitPlayer, simulate, simulateDuel, levelSkill, LEVELS, seeded, CURVE} from '../js/engine/bot.js';
import {applyVisit} from '../js/engine/x01.js';

test('Scheibe: Zielpunkte liegen im richtigen Feld', () => {
  for (let n = 1; n <= 20; n++) for (const [p, m] of [['', 1], ['D', 2], ['T', 3]]) assert.deepEqual(fieldAt(...aimPoint(p + n)), {n, m, v: n * m});
  assert.equal(fieldAt(0, 0).v, 50); assert.equal(fieldAt(10, 0).v, 25); assert.equal(fieldAt(0, 171).v, 0);
});
test('Zielwahl: jeder Rest liefert ein gültiges Ziel und ist ohne Streuung spielbar', () => {
  for (const out of ['double', 'single', 'master']) for (let r = out === 'single' ? 1 : 2; r <= 501; r++) {
    for (const left of [1, 2, 3]) assert.ok(chooseTarget(r, left, out));
    assert.equal(throwVisit(r, {score: 0, finish: 0}, out, seeded(1)).bust, false, `${out} ${r}`);
  }
});
test('Aufnahmen folgen den X01-Regeln', () => {
  const rnd = seeded(3);
  for (const out of ['double', 'single', 'master']) for (let i = 0; i < 20000; i++) {
    const rest = 2 + Math.floor(rnd() * 300), v = throwVisit(rest, {score: 30, finish: 30}, out, rnd);
    assert.equal(v.score, v.darts.reduce((a, d) => a + d.v, 0));
    if (v.checkout) { assert.equal(v.score, rest); assert.ok(applyVisit(rest, v.score, out).checkout); assert.equal(v.count, v.darts.length); }
    else if (!v.bust) { assert.equal(applyVisit(rest, v.score, out).bust, false); assert.equal(v.darts.length, 3); }
  }
});
test('Eichkurve fällt durchgehend', () => { for (let i = 1; i < CURVE.length; i++) for (const c of [1, 2, 3]) assert.ok(CURVE[i][c] < CURVE[i - 1][c]); });
test('Computer-Stufen treffen ihren Average', () => {
  for (const l of LEVELS) { const s = levelSkill(l.avg), a = simulateDuel(s, s, {legs: 2500, rnd: seeded(11)}).average; assert.ok(Math.abs(a - l.avg) < 2, `${l.name}: ${a}`); }
});
test('Spieler: Punkten und Checkquote werden getroffen', () => {
  const s = fitPlayer({scoring_visits: 207, scoring_darts: 621, scoring_points: 12883, finish_visits: 92, finishes: 23});
  const r = simulate(s, {legs: 4000, rnd: seeded(5)});
  assert.ok(Math.abs(r.scoring - 62.2) < 2, r.scoring); assert.ok(Math.abs(r.finishRate - .25) < .03, r.finishRate);
});
test('Spieler: zu wenig Daten → kein Gegner, nie gecheckt → checkt trotzdem irgendwann', () => {
  assert.equal(fitPlayer({scoring_visits: 9, scoring_darts: 27, scoring_points: 400}), null); assert.equal(fitPlayer(null), null);
  const r = simulate(fitPlayer({scoring_visits: 41, scoring_darts: 123, scoring_points: 1227, finish_visits: 19, finishes: 0}), {legs: 500, rnd: seeded(2)});
  assert.ok(r.finishRate > .015, r.finishRate);
});
