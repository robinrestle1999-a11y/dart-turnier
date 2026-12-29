/* Statistik eines Spielers über alle Turniere (nur Gesamt-Admins).
   Persönliche Wurfwerte kommen nur aus Einzel-Startplätzen; bei Teams ist nicht
   gespeichert, wer geworfen hat – deren Spiele stehen nur in der Liste. */
import {esc, fmtDate} from '../ui/common.js';
import {computeStats} from '../engine/x01.js';

export const de = (x, n = 1) => x === null || x === undefined ? '–' : x.toFixed(n).replace('.', ',');
const OUT = {double: 'Double-Out', single: 'Single-Out', master: 'Master-Out'};

/** Kennzahlen aus Aufnahmen (Zeilen von admin_player_profile) */
export function summarize(visits) {
  if (!visits.length) return null;
  const s = computeStats(visits.map(v => ({...v, entry: 'x', match: v.match_id})))[0];
  const pts = v => v.bust ? 0 : v.score;
  const score = visits.filter(v => v.rest_before > 170), fin = visits.filter(v => v.rest_before <= 50 && v.out_mode === 'double');
  const legs = new Set(visits.map(v => `${v.match_id}|${v.set_no}|${v.leg_no}`)).size;
  return {...s, legs,
    scoring: score.length ? score.reduce((a, v) => a + pts(v), 0) / score.reduce((a, v) => a + v.darts, 0) * 3 : null,
    finishVisits: fin.length, finishes: fin.filter(v => v.checkout).length,
    finishRate: fin.length ? fin.filter(v => v.checkout).length / fin.length * 100 : null,
    bustRate: visits.filter(v => v.bust).length / visits.length * 100};
}

const tile = (label, value, note = '') => `<div class="stat-tile"><span>${label}</span><b>${value}</b>${note ? `<small>${note}</small>` : ''}</div>`;

export async function renderPlayerStats(main, {db}, id) {
  main.innerHTML = '<div class="card mut">Statistik wird geladen …</div>';
  const [players, prof] = await Promise.all([db.listPlayers(), db.playerProfile(id)]);
  const p = players.find(x => x.id === id);
  if (!p) { main.innerHTML = '<div class="card">Diesen Spieler gibt es nicht mehr. <a href="#/spieler">Zur Spielerdatenbank</a></div>'; return; }
  let tid = '';
  const draw = () => {
    const visits = prof.visits.filter(v => !tid || v.tournament_id === tid);
    const matches = prof.matches.filter(m => !tid || m.tournament_id === tid);
    const s = summarize(visits), own = matches.filter(m => !m.team), won = own.filter(m => m.won).length;
    const byMatch = {}; for (const v of prof.visits) (byMatch[v.match_id] ||= []).push(v);
    const tname = Object.fromEntries(prof.tournaments.map(t => [t.id, t.name]));
    main.innerHTML = `<p class="small"><a href="#/spieler">← Spielerdatenbank</a></p>
      <div class="row" style="margin-bottom:16px"><h1 style="margin:0">${esc(p.name)}</h1>${p.nickname ? `<span class="mut">„${esc(p.nickname)}“</span>` : ''}${p.is_test ? '<span class="badge test">Test</span>' : ''}
        <div class="spacer"></div>
        ${prof.tournaments.length > 1 ? `<label class="row small">Turnier <select id="tsel"><option value="">Alle Turniere</option>${prof.tournaments.map(t => `<option value="${t.id}" ${t.id === tid ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>` : ''}</div>
      ${s ? `<div class="stat-tiles">
          ${tile('Average', de(s.average), `${s.darts} Darts`)}
          ${tile('Erste 9 Darts', de(s.first9))}
          ${tile('Beim Punkten', de(s.scoring), 'mehr als 170 Rest')}
          ${tile('Checkquote', s.finishRate === null ? '–' : de(s.finishRate) + ' %', s.finishRate === null ? 'nur bei Double-Out' : `${s.finishes} von ${s.finishVisits} bei höchstens 50 Rest`)}
          ${tile('Spiele gewonnen', `${won} / ${own.length}`, own.length ? de(won / own.length * 100, 0) + ' %' : '')}
          ${tile('Legs gewonnen', `${s.legsWon} / ${s.legs}`)}
          ${tile('Höchste Aufnahme', s.highest)}
          ${tile('Höchstes Finish', s.highestFinish || '–')}
          ${tile('180 / 140+ / 100+', `${s.n180} / ${s.n140} / ${s.n100}`)}
          ${tile('Bestes Leg', s.bestLeg ? s.bestLeg + ' Darts' : '–')}
          ${tile('Bester Spiel-Average', de(s.bestMatchAverage))}
          ${tile('Überworfen', de(s.bustRate) + ' %', 'der Aufnahmen')}
        </div>` : `<div class="card mut">Noch keine persönlichen Wurfdaten${matches.some(m => m.team) ? ' – bisher nur im Team gespielt' : ''}.</div>`}
      ${!tid && prof.tournaments.length ? `<div class="card stack"><h2>Je Turnier</h2><div class="tscroll"><table class="tbl"><thead><tr><th>Turnier</th><th class="hide-sm">Modus</th><th>Siege</th><th>Ø</th><th class="hide-sm">Erste 9</th><th>Checkquote</th></tr></thead><tbody>
        ${prof.tournaments.map(t => { const x = summarize(prof.visits.filter(v => v.tournament_id === t.id)), ms = prof.matches.filter(m => m.tournament_id === t.id && m.team === t.team);
          return `<tr><td><b>${esc(t.name)}</b>${t.team ? ` <span class="badge">Team ${esc(t.entry)}</span>` : ''}<br><span class="small mut">${fmtDate(t.date)}</span></td><td class="hide-sm">${t.start_score} ${OUT[t.out_mode] || ''}</td>
            <td class="num">${ms.filter(m => m.won).length} / ${ms.length}</td><td class="num">${x && !t.team ? de(x.average) : '–'}</td><td class="num hide-sm">${x && !t.team ? de(x.first9) : '–'}</td><td class="num">${x && !t.team && x.finishRate !== null ? de(x.finishRate) + ' %' : '–'}</td></tr>`; }).join('')}
        </tbody></table></div></div>` : ''}
      ${matches.length ? `<div class="card stack"><h2>Spiele</h2><div class="tscroll"><table class="tbl"><thead><tr><th>Gegner</th><th class="hide-sm">Runde</th><th>Ergebnis</th><th>Ø</th></tr></thead><tbody>
        ${matches.map(m => { const x = !m.team && byMatch[m.id] ? summarize(byMatch[m.id]) : null;
          return `<tr><td><b>${esc(m.opponent || '–')}</b>${m.team ? ' <span class="badge">Team</span>' : ''}<br><span class="small mut">${esc(tname[m.tournament_id] || '')}</span></td><td class="hide-sm">${esc(m.round)}</td>
            <td class="num ${m.won ? 'ok-t' : 'bad-t'}">${m.source === 'walkover' ? (m.won ? 'Sieg kampflos' : 'Niederlage kampflos') : `${m.won ? 'Sieg' : 'Niederlage'} ${m.for}:${m.against}`}</td><td class="num">${x ? de(x.average) : '–'}</td></tr>`; }).join('')}
        </tbody></table></div></div>` : ''}
      <p class="small mut">Gewertet werden beendete Spiele an Einzel-Startplätzen. Bei Teams ist nicht gespeichert, wer geworfen hat.</p>`;
    const sel = main.querySelector('#tsel'); if (sel) sel.onchange = () => { tid = sel.value; draw(); };
  };
  draw();
}
