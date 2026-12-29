// Erzeugt die Eichkurve in js/engine/bot.js neu: node test/bot_calibrate.mjs
import {readFileSync, writeFileSync} from 'node:fs';
import {simulate, simulateDuel, seeded} from '../js/engine/bot.js';
const rows = [6, 8, 10, 12, 14, 17, 20, 24, 28, 33, 38, 45, 53, 62, 75, 90, 110].map((s, i) => {
  const r = simulate({score: s, finish: s}, {legs: s > 50 ? 3000 : 6000, rnd: seeded(1000 + i)});
  return [s, +r.scoring.toFixed(1), +r.finishRate.toFixed(3), +simulateDuel({score: s, finish: s}, {score: s, finish: s}, {legs: s > 50 ? 3000 : 6000, rnd: seeded(2000 + i)}).average.toFixed(1)];
});
const f = new URL('../js/engine/bot.js', import.meta.url), src = readFileSync(f, 'utf8');
writeFileSync(f, src.replace(/\/\*CURVE\*\/[\s\S]*?\/\*END\*\//, () => `/*CURVE*/\nexport const CURVE = [\n${rows.map(r => '  ' + JSON.stringify(r).replace(/,/g, ', ')).join(',\n')},\n];\n/*END*/`));
console.table(rows);
