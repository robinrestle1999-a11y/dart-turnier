/* Karte „Spiel an Scheibe X“ für Live- und TV-Ansicht */
import {esc} from './common.js';
import {checkout} from '../engine/x01.js';
import {formatLabel} from '../engine/bracket.js';
import {entryName, roundOf, liveState, walkons} from '../live-data.js';

export function liveCard(S, board, m) {
  if (!m) return `<div class="lc free"><div class="lc-head"><b>Scheibe ${board.number}</b>${board.name ? `<span>${esc(board.name)}</span>` : ''}<em>frei</em></div>
    <div class="lc-empty">wartet auf das nächste Spiel</div></div>`;
  const r = roundOf(S, m);
  const fmt = formatLabel({sets: m.sets_to_win ?? r.sets_to_win ?? 0, legs: m.legs_to_win ?? r.legs_to_win ?? 2});
  if (m.status !== 'live') {
    const song = s => walkons(S, m['entry_' + s]).map(x => `<div class="lc-song">🎵 ${esc(x)}</div>`).join('');
    return `<div class="lc queued"><div class="lc-head"><b>Scheibe ${board.number}</b><span>${esc(r.name || '')}</span><em>aufgerufen</em></div>
      <div class="lc-call"><div><b>${esc(entryName(S, m.entry_a))}</b>${song('a')}</div><span class="lc-vs">gegen</span><div><b>${esc(entryName(S, m.entry_b))}</b>${song('b')}</div></div>
      <div class="lc-foot">${esc(fmt)}</div></div>`;
  }
  const {st, last, avg, sets} = liveState(S, m);
  const row = s => {
    const on = !st.winner && st.toThrow === s, rest = st.rest[s];
    const hint = on && rest <= 170 ? checkout(rest, 3, S.t.out_mode) : null;
    const l = last(s), a = avg(s);
    return `<div class="lc-row ${on ? 'on' : ''} ${st.winner === s ? 'won' : ''}">
      <div class="lc-name"><span>${st.starter === s && !st.winner ? '<i class="c-dot" title="Anwurf"></i>' : ''}${esc(entryName(S, m['entry_' + s]))}</span>
        <small>${a !== null ? 'Ø ' + a.toFixed(1) : ''}${l ? ` · zuletzt ${l.bust ? 'Bust' : l.score}` : ''}${hint ? ` · <span class="lc-hint">${hint.join(' ')}</span>` : ''}</small></div>
      ${sets ? `<div class="lc-num">${st.sets[s]}</div>` : ''}<div class="lc-num">${st.legs[s]}</div><div class="lc-rest">${st.winner ? '' : rest}</div>
    </div>`;
  };
  return `<div class="lc live ${sets ? 'with-sets' : ''}"><div class="lc-head"><b>Scheibe ${board.number}</b><span>${esc(r.name || '')} · ${esc(fmt)}</span><em>${st.winner ? 'beendet' : 'läuft'}</em></div>
    <div class="lc-cols"><span></span>${sets ? '<span>Sätze</span>' : ''}<span>Legs</span><span>Rest</span></div>
    ${row('a')}${row('b')}</div>`;
}
