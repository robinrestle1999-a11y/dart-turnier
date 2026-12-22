/*
  Turnierbetrieb am Hallen-Bildschirm: welche Ansichten in welcher Reihenfolge und wie lange.
  Gespeichert in tournaments.screen.flow = [{k, on, sec}, …]
*/
export const FLOW_OPTS = {
  live:    {label: 'Laufende Spiele', desc: 'bis zu 4 Spiele gleichzeitig mit Restpunkten', per: 'je Seite'},
  boards:  {label: 'Scheibe für Scheibe', desc: 'ein Spiel groß mit Restpunkten, Leg-Verlauf und Vergleich – auch aufgerufene Spiele', per: 'je Scheibe'},
  all:     {label: 'Alle Spiele kompakt', desc: 'alle laufenden Spiele in einer Liste, nur Legs/Sets', per: ''},
  ranks:   {label: 'Ranglisten', desc: 'die unten ausgewählten Listen', per: ''},
  results: {label: 'Letzte Ergebnisse', desc: 'die zuletzt beendeten Spiele', per: ''},
  wall:    {label: 'Scheibenwand', desc: 'alle Scheiben als Kacheln auf einmal, mit Aufrufen (ganze Breite)', per: ''},
  table:   {label: 'Anzeigetafel', desc: 'alle Scheiben als Zeilen auf einmal, mit Aufrufen (ganze Breite)', per: ''},
};
export const DEFAULT_FLOW = [
  {k: 'live', on: true, sec: 20}, {k: 'boards', on: false, sec: 12}, {k: 'all', on: false, sec: 12},
  {k: 'ranks', on: true, sec: 15}, {k: 'results', on: false, sec: 12},
  {k: 'wall', on: false, sec: 20}, {k: 'table', on: false, sec: 20},
];
const PRESET_AUTO2 = [
  {k: 'boards', on: true, sec: 12}, {k: 'all', on: true, sec: 12}, {k: 'ranks', on: true, sec: 15},
  {k: 'live', on: false, sec: 20}, {k: 'results', on: false, sec: 12},
];
export const MIN_SEC = 5, MAX_SEC = 120;
const clampSec = s => Math.min(MAX_SEC, Math.max(MIN_SEC, Math.round(+s || 0) || 15));

/** Abfolge aus den Bildschirm-Einstellungen – vollständig, gültig, ohne Doppelte */
export function normFlow(screen) {
  const raw = Array.isArray(screen?.flow) && screen.flow.length ? screen.flow : screen?.mode === 'auto2' ? PRESET_AUTO2 : DEFAULT_FLOW;
  const seen = new Set(), out = [];
  for (const x of raw) if (x && FLOW_OPTS[x.k] && !seen.has(x.k)) { seen.add(x.k); out.push({k: x.k, on: !!x.on, sec: clampSec(x.sec)}); }
  for (const d of DEFAULT_FLOW) if (!seen.has(d.k)) out.push({...d, on: false});
  if (!out.some(x => x.on)) out[0].on = true;
  return out;
}
