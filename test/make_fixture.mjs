// Erzeugt einen Turnierbaum als JSON für die Datenbank-Tests: node test/make_fixture.mjs <anzahl> <format> <reset>
import {generateBracket, defaultFormats} from '../js/engine/bracket.js';
const n = +(process.argv[2] || 27), format = process.argv[3] || 'double_ko', reset = process.argv[4] !== 'false';
const id = i => `e0000000-0000-0000-0000-${String(i).padStart(12, '0')}`;
const entries = Array.from({length: n}, (_, i) => id(i + 1));
const b = generateBracket({format, entries, grandFinalReset: reset});
process.stdout.write(JSON.stringify({bracket: b, formats: defaultFormats(b)}));
