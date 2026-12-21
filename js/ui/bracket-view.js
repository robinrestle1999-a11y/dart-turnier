/* =========================================================================
   Darstellung eines Turnierbaums (Vorschau, Turnierleitung, Live, TV)
   ========================================================================= */
import {esc} from './common.js';
import {formatLabel} from '../engine/bracket.js';

const SECTION = {W: 'Winner-Bracket', L: 'Loser-Bracket', GF: 'Finale', P3: 'Spiel um Platz 3'};
const SECTION_KO = {W: 'Turnierbaum', P3: 'Spiel um Platz 3'};

/** Kurzbezeichnung eines Spiels, z. B. „W1-3“ → „WB 1·3“ */
export function matchLabel(key) {
  const m = /^(W|L|GF|P3)(\d+)-(\d+)$/.exec(key || '');
  if (!m) return key;
  if (m[1] === 'GF') return m[2] === '1' ? 'Grand Final' : 'Entscheidung';
  if (m[1] === 'P3') return 'Platz 3';
  return `${m[1] === 'W' ? 'WB' : 'LB'} ${m[2]}·${m[3]}`;
}

/**
 * Wandelt Spiele (aus der Datenbank) in Anzeige-Objekte.
 * names: {entryId: Anzeigename}; boards: {boardId: Nummer}
 */
export function viewFromDb(rounds, matches, names, boards = {}) {
  const rk = Object.fromEntries(rounds.map(r => [r.id, r.key]));
  const hint = {};
  for (const m of matches) {
    if (m.winner_to_key) hint[m.winner_to_key + ':' + m.winner_to_slot] = 'Sieger ' + matchLabel(m.key);
    if (m.loser_to_key) hint[m.loser_to_key + ':' + m.loser_to_slot] = 'Verlierer ' + matchLabel(m.key);
    if (m.reset_key) { hint[m.reset_key + ':a'] = 'falls nötig'; hint[m.reset_key + ':b'] = 'falls nötig'; }
  }
  const roundById = Object.fromEntries(rounds.map(r => [r.id, r]));
  const sets = m => (m.sets_to_win ?? roundById[m.round_id]?.sets_to_win ?? 0) > 0;
  return matches.map(m => {
    const setMode = sets(m);
    const slot = s => {
      const id = m['entry_' + s];
      const shown = ['live', 'done'].includes(m.status) || m.result_source === 'admin';
      let score = shown ? (setMode ? m['sets_' + s] : m['legs_total_' + s]) : null, legs = null;
      if (setMode && shown) {
        if (m.status === 'live') legs = m['legs_' + s];                       // Legs im laufenden Set
        else if (!(m.sets_a || m.sets_b)) { legs = m['legs_total_' + s]; score = ''; }   // ohne Sets gespielt
      }
      return {name: id ? names[id] || '?' : null, bye: m['bye_' + s], hint: hint[m.key + ':' + s], score, legs, setMode,
        win: m.winner && m.winner === id};
    };
    return {key: m.key, round_key: rk[m.round_id], position: m.position, status: m.status, board: boards[m.board_id] || null,
      conditional: m.conditional, to: m.winner_to_key || null, a: slot('a'), b: slot('b')};
  });
}

/** Wandelt eine Vorschau aus js/engine/bracket.js (initState) in Anzeige-Objekte */
export function viewFromEngine(state, names) {
  const hint = s => s.from ? `${s.from.kind === 'winner_to' ? 'Sieger' : 'Verlierer'} ${matchLabel(s.from.match)}` : null;
  return state.matches.map(m => ({key: m.key, round_key: m.round_key, position: m.position, status: m.status, conditional: m.conditional, to: m.winner_to?.match || null,
    a: {name: m.a.entry ? names[m.a.entry] : null, bye: m.a.bye, hint: hint(m.a), seed: m.a.seed},
    b: {name: m.b.entry ? names[m.b.entry] : null, bye: m.b.bye, hint: hint(m.b), seed: m.b.seed}}));
}

const STATUS = {pending: '', ready: 'bereit', queued: 'aufgerufen', live: 'läuft', done: '', bye: 'Freilos', skipped: 'entfällt'};

function slotHtml(s, showSeeds) {
  const cls = s.win ? 'win' : '';
  const nums = s.setMode
    ? `<span class="sc"><b>${s.score ?? ''}</b><b class="lg">${s.legs ?? ''}</b></span>`   // Sets | Legs
    : s.score != null ? `<b>${s.score}</b>` : '';
  if (s.name) return `<div class="slot ${cls}"><span class="nm">${showSeeds && s.seed ? `<i class="seed">${s.seed}</i>` : ''}${esc(s.name)}</span>${nums}</div>`;
  if (s.bye) return `<div class="slot bye"><span class="nm">Freilos</span></div>`;
  return `<div class="slot open"><span class="nm">${esc(s.hint || '—')}</span></div>`;
}

/**
 * HTML des Baums. rounds: [{key, bracket, name, sets_to_win|sets, legs_to_win|legs}]
 * opts.hideByes: reine Freilos-Spiele ausblenden; opts.onMatch: Spiele anklickbar (data-match)
 */
export function renderBracket(rounds, views, {hideByes = true, clickable = false, showSeeds = false, formats = null} = {}) {
  const byRound = {};
  for (const v of views) (byRound[v.round_key] ||= []).push(v);
  const isDouble = rounds.some(r => r.bracket === 'L');
  const groups = ['W', 'L', 'GF', 'P3'].map(b => ({b, rounds: rounds.filter(r => r.bracket === b)})).filter(g => g.rounds.length);
  return `<div class="bracket">${groups.map(g => `
    <section class="br-section"><h3>${(isDouble ? SECTION : SECTION_KO)[g.b]}</h3>
      <div class="br-cols">${g.rounds.map(r => {
        const ms = (byRound[r.key] || []).sort((x, y) => x.position - y.position);
        const shown = hideByes ? ms.filter(m => !(m.status === 'bye' && (!m.a.name || !m.b.name) && r.bracket !== 'W') ) : ms;
        if (hideByes && ms.length && !shown.length) return '';   // Runde nur aus Freilosen → weglassen
        const f = formats ? formats[r.key] : {sets: r.sets_to_win ?? r.sets ?? 0, legs: r.legs_to_win ?? r.legs ?? 2};
        return `<div class="br-col"><div class="br-head"><b>${esc(r.name)}</b><span>${f ? esc(formatLabel(f)) : ''}</span></div>
          <div class="br-matches">${shown.map(m => `
            <div class="br-match st-${m.status} ${m.conditional ? 'cond' : ''}" data-key="${esc(m.key)}"${m.to ? ` data-to="${esc(m.to)}"` : ''} ${clickable ? `data-match="${esc(m.key)}" tabindex="0"` : ''}>
              <div class="br-meta"><span>${esc(matchLabel(m.key))}</span><span>${m.board ? 'Scheibe ' + m.board + ' · ' : ''}${m.status === 'live' ? '<b class="br-live"><i class="ldot"></i>LIVE</b>' : STATUS[m.status] || ''}</span></div>
              ${slotHtml(m.a, showSeeds)}${slotHtml(m.b, showSeeds)}
            </div>`).join('')}</div></div>`;
      }).join('')}</div>
    </section>`).join('')}</div>`;
}

/**
 * Verbindungslinien im Baum: vom Spiel zum Spiel, in das der Sieger kommt – innerhalb eines Abschnitts
 * (Winner-, Loser-Bracket). Nach dem Einfügen des HTML aufrufen; berücksichtigt CSS-zoom.
 */
export function drawBracketLines(root = document) {
  root.querySelectorAll('.br-cols').forEach(cols => {
    cols.querySelector(':scope > svg.br-lines')?.remove();
    const W = cols.offsetWidth, H = cols.offsetHeight;
    if (!W) return;                                     // (noch) nicht sichtbar
    const cr = cols.getBoundingClientRect(), k = cr.width / W || 1;
    const els = Object.fromEntries([...cols.querySelectorAll('.br-match[data-key]')].map(e => [e.dataset.key, e]));
    let done = '', open = '';
    for (const e of Object.values(els)) {
      const t = e.dataset.to && els[e.dataset.to];
      if (!t) continue;
      const a = e.getBoundingClientRect(), b = t.getBoundingClientRect();
      const x1 = (a.right - cr.left) / k, y1 = (a.top + a.height / 2 - cr.top) / k;
      const x2 = (b.left - cr.left) / k, y2 = (b.top + b.height / 2 - cr.top) / k;
      if (x2 <= x1) continue;
      const xm = Math.round((x1 + x2) / 2), path = `M${x1.toFixed(1)} ${y1.toFixed(1)}H${xm}V${y2.toFixed(1)}H${x2.toFixed(1)}`;
      if (e.classList.contains('st-done') || e.classList.contains('st-bye')) done += path; else open += path;
    }
    if (!done && !open) return;
    cols.insertAdjacentHTML('afterbegin', `<svg class="br-lines" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">
      <path class="open" d="${open}"/><path class="done" d="${done}"/></svg>`);
  });
}
// bei Größenänderung des Fensters alle Bäume neu verbinden
if (typeof window !== 'undefined' && !window.__brLines) {
  window.__brLines = true;
  let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => drawBracketLines(document), 150); });
}
