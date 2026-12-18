/* =========================================================================
   Spielzusammenfassung im Nachgang: Klick auf ein Spiel im Turnierbaum oder in
   den Ergebnissen. Nutzt die gespeicherten Aufnahmen (visits) des Spiels.
   ========================================================================= */
import {esc, modal} from './common.js';
import {computeStats} from '../engine/x01.js';

const fmt = (v, d = 1) => (v === null || v === undefined || Number.isNaN(v) ? '–' : typeof v === 'number' ? v.toFixed(d).replace('.', ',') : v);

/** Daten fürs Spiel aufbereiten (testbar ohne DOM) */
export function summarize(m, visits) {
  const vs = [...visits].sort((a, b) => a.seq_no - b.seq_no);
  const side = v => v.side || (v.entry_id === m.entry_a ? 'a' : 'b');
  const stats = computeStats(vs.map(v => ({...v, entry: side(v), match: 'm', set_no: v.set_no || 1, leg_no: v.leg_no || 1, visit_no: v.visit_no || 99, darts: v.darts || 3})));
  const of = s => stats.find(x => x.entry === s) || {average: 0, first9: 0, highest: 0, n180: 0, n140: 0, n100: 0, highestFinish: 0, bestLeg: null, checkoutRate: null, darts: 0, legsWon: 0};
  const askedDoubles = vs.some(v => v.darts_on_double !== null && v.darts_on_double !== undefined);
  // Legs der Reihe nach: Sieger, Darts des Siegers, Finish
  const legs = [];
  for (const v of vs) {
    const key = `${v.set_no || 1}|${v.leg_no || 1}`;
    let L = legs.find(l => l.key === key);
    if (!L) { L = {key, set: v.set_no || 1, leg: v.leg_no || 1, darts: {a: 0, b: 0}, winner: null, finish: 0}; legs.push(L); }
    L.darts[side(v)] += v.darts || 3;
    if (v.checkout && !v.bust) { L.winner = side(v); L.finish = v.score; }
  }
  return {a: of('a'), b: of('b'), legs, askedDoubles, hasData: vs.length > 0};
}

export function summaryHtml(m, visits, {nameA, nameB, round = ''}) {
  const s = summarize(m, visits);
  const sets = (m.sets_to_win || 0) > 0;
  const res = m.result_source === 'walkover' ? 'kampflos' : sets ? `${m.sets_a}:${m.sets_b} Sets` : `${m.legs_total_a ?? m.legs_a}:${m.legs_total_b ?? m.legs_b} Legs`;
  const win = x => (m.winner && m.winner === m['entry_' + x] ? 'win' : '');
  const head = `<div class="ms-head"><span class="ms-n ${win('a')}">${esc(nameA)}</span><b class="ms-res">${esc(res)}</b><span class="ms-n ${win('b')}">${esc(nameB)}</span></div>
    <p class="small mut ms-sub">${esc(round)}${m.status === 'live' ? ' · läuft gerade' : m.status === 'done' ? '' : ' · noch nicht gespielt'}${m.result_source === 'admin' ? ' · Ergebnis von Hand eingetragen' : ''}</p>`;
  if (!s.hasData) return `${head}<p class="mut">Für dieses Spiel gibt es keine Wurfdaten${m.result_source === 'walkover' ? ' (kampflos)' : m.result_source === 'admin' ? ' – das Ergebnis wurde von Hand eingetragen' : ''}.</p>`;
  const rows = [
    ['Ø 3 Darts', 'average', v => fmt(v, 1)], ['Ø erste 9 Darts', 'first9', v => fmt(v, 1)], ['Höchste Aufnahme', 'highest', v => v || '–'],
    ['180er', 'n180', v => v || '–'], ['140+', 'n140', v => v || '–'], ['100+', 'n100', v => v || '–'],
    ['Höchstes Finish', 'highestFinish', v => v || '–'], ['Bestes Leg (Darts)', 'bestLeg', v => v ?? '–', true],
    ...(s.askedDoubles ? [['Checkout-Quote', 'checkoutRate', v => (v === null ? '–' : fmt(v, 0) + ' %')]] : []),
    ['Darts gesamt', 'darts', v => v, null],
  ];
  const best = (k, lower) => { if (lower === null) return ''; const a = s.a[k], b = s.b[k]; if (a == null || b == null || a === b || (!a && !b)) return ''; return (lower ? a < b : a > b) ? 'a' : 'b'; };
  const table = `<table class="ms-tbl"><tbody>${rows.map(([l, k, f, lower]) => { const bw = best(k, lower); return `<tr><td class="${bw === 'a' ? 'top' : ''}">${f(s.a[k])}</td><th>${l}</th><td class="${bw === 'b' ? 'top' : ''}">${f(s.b[k])}</td></tr>`; }).join('')}</tbody></table>`;
  const legs = s.legs.length ? `<h4 class="ms-h">Legs</h4><div class="ms-legs">${s.legs.map(L => `<div class="ms-leg ${L.winner ? '' : 'open'}">
      <span class="ms-lno">${sets ? `S${L.set} · ` : ''}L${L.leg}</span>
      <span class="${L.winner === 'a' ? 'win' : ''}">${L.winner === 'a' ? `${L.darts.a} Darts<small>Finish ${L.finish}</small>` : L.darts.a ? `${L.darts.a} Darts` : ''}</span>
      <span class="${L.winner === 'b' ? 'win' : ''}">${L.winner === 'b' ? `${L.darts.b} Darts<small>Finish ${L.finish}</small>` : L.darts.b ? `${L.darts.b} Darts` : ''}</span></div>`).join('')}</div>` : '';
  return `${head}${table}${legs}`;
}

/** Zusammenfassung als Fenster öffnen; loadVisits liefert die Aufnahmen (sofort oder per Abfrage) */
export async function openSummary(m, {nameA, nameB, round, loadVisits}) {
  let visits = [];
  try { visits = await loadVisits(); } catch { visits = []; }
  await modal({title: 'Spielzusammenfassung', body: `<div class="ms">${summaryHtml(m, visits, {nameA, nameB, round})}</div>`, buttons: [{label: 'Schließen', value: null, primary: true}]});
}
