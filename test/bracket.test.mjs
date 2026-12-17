// Tests der Turnierlogik: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateBracket, initState, reportResult, readyMatches, isFinished, placements, seedOrder, drawOrder, defaultFormats, formatLabel} from '../js/engine/bracket.js';

// reproduzierbarer Zufall
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const ids = n => Array.from({length: n}, (_, i) => 'S' + (i + 1));

function playThrough(bracket, rnd) {
  const st = initState(bracket);
  const losses = {}, played = [];
  let guard = 0;
  while (readyMatches(st).length) {
    if (++guard > 1000) throw new Error('Endlosschleife');
    const m = readyMatches(st)[0];
    assert.ok(m.a.entry && m.b.entry, `Spiel ${m.key} hat zwei echte Gegner`);
    assert.notEqual(m.a.entry, m.b.entry, `Spiel ${m.key}: niemand spielt gegen sich selbst`);
    const w = rnd() < 0.5 ? m.a.entry : m.b.entry;
    const l = w === m.a.entry ? m.b.entry : m.a.entry;
    losses[l] = (losses[l] || 0) + 1;
    played.push([m.key, m.a.entry, m.b.entry]);
    reportResult(st, m.key, w);
  }
  return {st, losses, played};
}

test('Setzreihenfolge: 1 und 2 nur im Finale', () => {
  assert.deepEqual(seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  const o = seedOrder(32);
  assert.ok(o.indexOf(1) < 16 && o.indexOf(2) >= 16);
});

test('Auslosung: Gesetzte vorne, alle genau einmal', () => {
  const d = drawOrder(ids(10), ['S7', 'S3'], rng(1));
  assert.deepEqual(d.slice(0, 2), ['S7', 'S3']);
  assert.equal(new Set(d).size, 10);
});

for (const format of ['ko', 'double_ko']) {
  for (const reset of [true, false]) {
    if (format === 'ko' && !reset) continue;
    test(`${format}${format === 'double_ko' ? (reset ? ' mit Reset' : ' ohne Reset') : ''}: 3–64 Startplätze, je 20 zufällige Verläufe`, () => {
      for (let n = format === 'ko' ? 2 : 3; n <= 64; n++) {
        for (let run = 0; run < 20; run++) {
          const rnd = rng(n * 1000 + run);
          const b = generateBracket({format, entries: drawOrder(ids(n), [], rnd), grandFinalReset: reset});
          const {st, losses, played} = playThrough(b, rnd);
          assert.ok(isFinished(st), `n=${n}: Turnier läuft vollständig durch`);
          const pl = placements(b, st);
          assert.equal(pl.length, n, `n=${n}: alle Startplätze platziert`);
          assert.equal(pl.filter(p => p.place === 1).length, 1, `n=${n}: genau ein Sieger`);
          const champ = pl.find(p => p.place === 1).entry;
          if (format === 'ko') {
            assert.equal(played.length, n - 1, `n=${n}: K.O. hat n-1 Spiele`);
            for (const e of ids(n)) if (e !== champ) assert.equal(losses[e], 1);
          } else {
            const gf2 = st.matches.find(m => m.conditional);
            const extra = gf2 && gf2.status === 'done' ? 1 : 0;
            assert.equal(played.length, 2 * n - 2 + extra, `n=${n}: Doppel-K.O. hat 2n-2 (+Reset) Spiele`);
            assert.ok((losses[champ] || 0) <= 1, `n=${n}: Sieger hat höchstens 1 Niederlage`);
            for (const e of ids(n)) if (e !== champ) {
              const want = reset ? 2 : null;
              if (want) assert.equal(losses[e], 2, `n=${n}: ${e} scheidet nach genau 2 Niederlagen aus`);
              else assert.ok(losses[e] >= 1 && losses[e] <= 2);
            }
            assert.equal(pl.filter(p => p.place === 2).length, 1, `n=${n}: genau ein Zweiter`);
            if (n >= 3) assert.equal(pl.filter(p => p.place === 3).length, 1, `n=${n}: genau ein Dritter`);
          }
        }
      }
    });
  }
}

test('K.O. mit Spiel um Platz 3', () => {
  const b = generateBracket({format: 'ko', entries: ids(8), thirdPlace: true});
  const {st, played} = playThrough(b, rng(5));
  assert.equal(played.length, 8);
  const pl = placements(b, st);
  assert.deepEqual(pl.slice(0, 4).map(p => p.place), [1, 2, 3, 4]);
});

test('32 Startplätze Doppel-K.O.: Aufbau wie erwartet', () => {
  const b = generateBracket({format: 'double_ko', entries: ids(32)});
  const cnt = r => b.matches.filter(m => m.round_key === r).length;
  assert.deepEqual([1, 2, 3, 4, 5].map(r => cnt('W' + r)), [16, 8, 4, 2, 1]);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map(r => cnt('L' + r)), [8, 8, 4, 4, 2, 2, 1, 1]);
  assert.equal(cnt('GF1'), 1); assert.equal(cnt('GF2'), 1);
  assert.equal(b.matches.length, 63);
});

test('27 Startplätze: Freilose werden ohne Spiel aufgelöst', () => {
  const b = generateBracket({format: 'double_ko', entries: ids(27)});
  const st = initState(b);
  const byes = st.matches.filter(m => m.status === 'bye').length;
  assert.ok(byes >= 5, 'Freilos-Spiele erkannt');
  assert.ok(readyMatches(st).every(m => m.round_key === 'W1'), 'zu Beginn sind nur WB-Runde-1-Spiele spielbereit');
});

test('Formatvorlage 32er Doppel-K.O.', () => {
  const b = generateBracket({format: 'double_ko', entries: ids(32)});
  const f = defaultFormats(b);
  assert.equal(f.W1.legs, 2); assert.equal(f.W3.legs, 3); assert.equal(f.W5.legs, 3);
  assert.equal(f.L1.legs, 2); assert.equal(f.L8.legs, 3); assert.equal(f.GF1.legs, 4);
  assert.equal(formatLabel({sets: 0, legs: 3}), 'Best of 5 Legs');
  assert.equal(formatLabel({sets: 2, legs: 3}), 'Best of 3 Sätze (je Best of 5 Legs)');
});

test('Wenige Revanchen im Loser-Bracket (32er Feld)', () => {
  let rematches = 0, total = 0;
  for (let run = 0; run < 50; run++) {
    const b = generateBracket({format: 'double_ko', entries: ids(32)});
    const {played} = playThrough(b, rng(run + 77));
    const seen = new Set();
    for (const [key, a, bb] of played) {
      const pair = [a, bb].sort().join('|');
      if (key.startsWith('L') && !key.startsWith('L8') && seen.has(pair)) rematches++;
      seen.add(pair); total++;
    }
  }
  assert.ok(rematches / 50 < 1, `durchschnittlich < 1 Revanche vor dem LB-Finale (war ${rematches / 50})`);
});
