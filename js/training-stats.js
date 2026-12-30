/* =========================================================================
   Statistik der Trainingsspiele (nur auf diesem Gerät gespeichert).
   Verlaufseintrag: {at, opp, start, out, la, lb, won, avg, darts, points, finish, first, v}
   v = Aufnahmen kompakt: [Seite, Punkte, Darts, Art, Leg]; Art: 0 normal, 1 überworfen, 2 Checkout.
   Ältere Einträge haben kein v – sie zählen nur bei Siegen, Average und höchstem Finish mit.
   ========================================================================= */
import {esc, modal} from './ui/common.js';
import {summarize, de} from './admin/player-stats.js';

export const OUT = {double: 'Double-Out', single: 'Single-Out', master: 'Master-Out'};
export const packVisits = vs => vs.map(v => [v.side, v.score, v.darts, v.checkout ? 2 : v.bust ? 1 : 0, v.leg_no]);

/** Aufnahmen einer Seite wieder ausführlich, mit Rest vor der Aufnahme */
export function sideVisits(g, side) {
  if (!g.v) return [];
  const rest = {}, no = {};
  return g.v.filter(x => x[0] === side).map(([, score, darts, art, leg]) => {
    rest[leg] ??= g.start; no[leg] = (no[leg] || 0) + 1;
    const r = {match_id: g.at, set_no: 1, leg_no: leg, visit_no: no[leg], score, darts, bust: art === 1, checkout: art === 2, out_mode: g.out, rest_before: rest[leg]};
    if (!r.bust) rest[leg] -= score;
    return r;
  });
}

const avgOf = gs => { const d = gs.reduce((a, g) => a + g.darts, 0); return d ? gs.reduce((a, g) => a + g.points, 0) / d * 3 : null; };
export const BANDS = [[0, 39, '0–39'], [40, 59, '40–59'], [60, 79, '60–79'], [80, 99, '80–99'], [100, 139, '100–139'], [140, 180, '140–180']];

/** Alles, was die Statistikseite zeigt. games: neueste zuerst */
export function aggregate(games) {
  const detailed = games.filter(g => g.v), vs = detailed.flatMap(g => sideVisits(g, 'a'));
  const by = {};
  for (const g of games) (by[g.opp] ||= []).push(g);
  const scoring = vs.filter(v => v.rest_before > 180);   // nur Aufnahmen, in denen frei gepunktet werden konnte
  return {
    games: games.length, detailed: detailed.length, won: games.filter(g => g.won).length,
    legsWon: games.reduce((a, g) => a + g.la, 0), legs: games.reduce((a, g) => a + g.la + g.lb, 0),
    average: avgOf(games), best: games.length ? Math.max(...games.map(g => g.avg)) : null, finish: Math.max(0, ...games.map(g => g.finish)),
    last5: games.length > 5 ? avgOf(games.slice(0, 5)) : null, before: games.length > 5 ? avgOf(games.slice(5)) : null,
    detail: summarize(vs),
    bands: BANDS.map(([lo, hi, label]) => { const n = scoring.filter(v => { const p = v.bust ? 0 : v.score; return p >= lo && p <= hi; }).length; return {label, n, share: scoring.length ? n / scoring.length * 100 : 0}; }),
    scoringVisits: scoring.length,
    opponents: Object.entries(by).map(([name, gs]) => { const o = summarize(gs.flatMap(g => sideVisits(g, 'b')));
      return {name, games: gs.length, won: gs.filter(g => g.won).length, avg: avgOf(gs), oppAvg: o ? o.average : null}; })
      .sort((a, b) => b.games - a.games || a.name.localeCompare(b.name)),
  };
}

const tile = (label, value, note = '') => `<div class="stat-tile"><span>${label}</span><b>${value}</b>${note ? `<small>${note}</small>` : ''}</div>`;
const day = at => new Date(at).toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit'});
const pct = x => x === null || x === undefined ? '–' : de(x) + ' %';

/** Average je Spiel, ältestes links. Gefüllt = gewonnen, Ring = verloren */
function trend(games, width) {
  const gs = games.slice(0, 30).reverse(), W = Math.max(300, width), H = 210, L = 34, Rr = 14, T = 22, B = 26;
  const vals = gs.map(g => g.avg);
  const lo = Math.max(0, Math.floor((Math.min(...vals) - 3) / 10) * 10), hi = Math.ceil((Math.max(...vals) + 3) / 10) * 10;
  const x = i => gs.length === 1 ? (L + W - Rr) / 2 : L + 8 + i * (W - L - Rr - 16) / (gs.length - 1), y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const step = hi - lo > 50 ? 20 : 10, ticks = []; for (let v = lo; v <= hi; v += step) ticks.push(v);
  const every = Math.ceil(gs.length / (W / 70)), hit = Math.min(44, gs.length > 1 ? x(1) - x(0) : 44), last = gs.length - 1;
  return `<svg class="t-chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="group" aria-label="Average je Spiel, letzte ${gs.length} Spiele">
    ${ticks.map(v => `<line x1="${L}" x2="${W - Rr}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
    <polyline points="${gs.map((g, i) => `${x(i)},${y(g.avg)}`).join(' ')}" class="line"/>
    ${gs.map((g, i) => `<circle cx="${x(i)}" cy="${y(g.avg)}" r="5" class="dot ${g.won ? 'won' : ''}"/>${i === last || i % every === 0 && last - i >= every * .7 ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${day(g.at)}</text>` : ''}`).join('')}
    <text x="${x(last)}" y="${y(gs[last].avg) - 11}" text-anchor="${gs.length > 1 ? 'end' : 'middle'}" class="val">${de(gs[last].avg)}</text>
    ${gs.map((g, i) => `<rect x="${x(i) - hit / 2}" y="${T}" width="${hit}" height="${H - T - B}" class="hit" data-game="${g.at}" tabindex="0" role="button" aria-label="${day(g.at)} gegen ${esc(g.opp)}, Average ${de(g.avg)}"><title>${day(g.at)} · ${esc(g.opp)} · ${g.la}:${g.lb} · Ø ${de(g.avg)}</title></rect>`).join('')}</svg>`;
}

/** Ein Spiel im Detail */
export function showGame(g) {
  const a = summarize(sideVisits(g, 'a')), b = summarize(sideVisits(g, 'b'));
  const rows = a && b ? [['Average', x => de(x.average)], ['Erste 9 Darts', x => de(x.first9)], ['Beim Punkten', x => de(x.scoring)], ['Checkquote', x => pct(x.finishRate)], ['Höchste Aufnahme', x => x.highest],
    ['180 / 140+ / 100+', x => `${x.n180} / ${x.n140} / ${x.n100}`], ['Höchstes Finish', x => x.highestFinish || '–'], ['Bestes Leg (Darts)', x => x.bestLeg || '–'], ['Überworfen', x => pct(x.bustRate)]] : [];
  const legs = g.v ? [...new Set(g.v.map(x => x[4]))].map(n => { const of = s => sideVisits(g, s).filter(v => v.leg_no === n), da = of('a'), db = of('b'), w = da.some(v => v.checkout) ? da : db;
    const loser = w === da ? db : da, left = g.start - loser.reduce((s, v) => s + (v.bust ? 0 : v.score), 0);
    return {n, won: w === da, darts: w.reduce((s, v) => s + v.darts, 0), left}; }) : [];
  return modal({title: `${g.won ? 'Sieg' : 'Niederlage'} ${g.la}:${g.lb} gegen ${g.opp}`, body: `<p class="small mut">${new Date(g.at).toLocaleString('de-DE', {day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'})} · ${g.start} ${OUT[g.out]}</p>
    ${rows.length ? `<table class="c-mstats"><thead><tr><th>Ich</th><th></th><th>${esc(g.opp)}</th></tr></thead><tbody>${rows.map(([l, f]) => `<tr><td>${f(a)}</td><th>${l}</th><td>${f(b)}</td></tr>`).join('')}</tbody></table>
      <h3 style="margin:16px 0 4px">Legs</h3><table><tbody>${legs.map(l => `<tr><td>Leg ${l.n}</td><td class="${l.won ? 'ok-t' : 'bad-t'}">${l.won ? 'gewonnen' : 'verloren'}</td><td class="num">${l.darts} Darts</td><td class="num mut">${l.won ? 'Gegner' : 'dein'} Rest ${l.left}</td></tr>`).join('')}</tbody></table>`
    : `<p>Average ${de(g.avg)} mit ${g.darts} Darts, höchstes Finish ${g.finish || '–'}.</p><p class="small mut">Bei diesem Spiel wurden die einzelnen Aufnahmen noch nicht gespeichert.</p>`}`,
    buttons: [{label: 'Schließen', value: 'ok', primary: true}]});
}

export const gameRows = games => games.map(g => `<tr class="t-row" data-game="${g.at}" tabindex="0" role="button"><td class="num">${day(g.at)}</td><td>${esc(g.opp)}<br><span class="small mut">${g.start} ${OUT[g.out]}</span></td><td class="num ${g.won ? 'ok-t' : 'bad-t'}">${g.la}:${g.lb}</td><td class="num">${de(g.avg)}</td></tr>`).join('');
export const bindGames = (root, games) => root.querySelectorAll('[data-game]').forEach(e => {
  const open = () => { const g = games.find(x => String(x.at) === e.dataset.game); if (g) showGame(g); };
  e.onclick = open; e.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } };
});

/**
 * Statistikseite. players: Spieler mit Turnierwerten (null = lädt), meId: eigener Spieler für den Vergleich
 * on: {me(id), clear()}
 */
export function renderTrainingStats(main, {games, players, meId, on}) {
  let opp = '', mode = '', all = false;
  const modeOf = g => `${g.start} ${OUT[g.out]}`;
  const draw = () => {
    const list = games.filter(g => (!opp || g.opp === opp) && (!mode || modeOf(g) === mode));
    const s = aggregate(list), d = s.detail, me = (players || []).find(p => p.id === meId);
    const opps = [...new Set(games.map(g => g.opp))].sort((a, b) => a.localeCompare(b)), modes = [...new Set(games.map(modeOf))];
    const max = Math.max(...s.bands.map(b => b.share), 1), diff = s.last5 === null ? null : s.last5 - s.before;
    const sel = (id, label, items, cur, first) => `<label class="row small">${label} <select id="${id}"><option value="">${first}</option>${items.map(o => `<option ${o === cur ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
    main.innerHTML = `<div class="row"><h1 style="margin:0">Trainingsstatistik</h1><div class="spacer"></div>
        ${opps.length > 1 ? sel('fo', 'Gegner', opps, opp, 'Alle') : ''}${modes.length > 1 ? sel('fm', 'Spielart', modes, mode, 'Alle') : ''}</div>
      ${!list.length ? '<div class="card mut">Keine Spiele mit dieser Auswahl.</div>' : `
      <div class="stat-tiles t-tiles">
        ${tile('Siege', `${s.won} / ${s.games}`, de(s.won / s.games * 100, 0) + ' %')}
        ${tile('Average', de(s.average), diff === null ? '' : `letzte 5 Spiele: ${de(s.last5)}`)}
        ${tile('Checkquote', d ? pct(d.finishRate) : '–', d && d.finishVisits ? `${d.finishes} von ${d.finishVisits} bei höchstens 50 Rest` : 'nur bei Double-Out')}
        ${tile('Beim Punkten', d ? de(d.scoring) : '–', 'mehr als 170 Rest')}
        ${tile('Erste 9 Darts', d ? de(d.first9) : '–')}
        ${tile('Legs gewonnen', `${s.legsWon} / ${s.legs}`)}
        ${tile('180 / 140+ / 100+', d ? `${d.n180} / ${d.n140} / ${d.n100}` : '–')}
        ${tile('Höchste Aufnahme', d ? d.highest : '–')}
        ${tile('Höchstes Finish', s.finish || '–')}
        ${tile('Bestes Leg', d && d.bestLeg ? d.bestLeg + ' Darts' : '–')}
        ${tile('Bestes Spiel', de(s.best), 'Average')}
        ${tile('Überworfen', d ? pct(d.bustRate) : '–', 'der Aufnahmen')}
      </div>
      ${s.detailed < s.games ? `<p class="small mut">${s.detailed ? `Checkquote, Punkten und Aufnahmen stammen aus ${s.detailed} von ${s.games} Spielen.` : 'Checkquote, Punkten und Aufnahmen erscheinen ab deinem nächsten Spiel.'} Ältere Spiele haben nur Ergebnis, Average und höchstes Finish gespeichert.</p>` : ''}
      <div class="card stack"><h2>Average je Spiel</h2><div id="trend"></div><p class="small mut t-key"><span><i class="won"></i>gewonnen</span><span><i></i>verloren</span><span>Antippen zeigt das Spiel</span></p></div>
      ${s.scoringVisits ? `<div class="card stack"><h2>So punktest du</h2><p class="small mut">Punkte je Aufnahme bei mehr als 180 Rest, ${s.scoringVisits} Aufnahmen</p>
        <div class="t-bands">${s.bands.map(b => `<span>${b.label}</span><div><i style="width:${b.share / max * 100}%"></i></div><b>${de(b.share, 0)} %</b><small>${b.n}×</small>`).join('')}</div></div>` : ''}
      <div class="card stack"><h2>Training und Turnier</h2>
        ${players === null ? '<p class="mut">Turnierwerte werden geladen …</p>' : !players.length ? '<p class="mut">Die Turnierwerte sind gerade nicht erreichbar.</p>' : `
        <label class="row small">Mein Spielername im Turnier <select id="me"><option value="">bitte wählen</option>${[...players].sort((a, b) => a.name.localeCompare(b.name)).map(p => `<option value="${p.id}" ${p.id === meId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
        ${me ? `<table><thead><tr><th></th><th>Training</th><th>Turnier</th></tr></thead><tbody>
          <tr><td>Average</td><td class="num"><b>${de(s.average)}</b></td><td class="num">${de(me.points / me.darts * 3)}</td></tr>
          <tr><td>Beim Punkten</td><td class="num"><b>${d ? de(d.scoring) : '–'}</b></td><td class="num">${de(me.scoring_points / me.scoring_darts * 3)}</td></tr>
          <tr><td>Checkquote</td><td class="num"><b>${d ? pct(d.finishRate) : '–'}</b></td><td class="num">${me.finish_visits ? pct(me.finishes / me.finish_visits * 100) : '–'}</td></tr></tbody></table>` : ''}`}</div>
      <div class="card stack"><h2>Bilanz je Gegner</h2><div class="tscroll"><table><thead><tr><th>Gegner</th><th>Siege</th><th>Mein Ø</th><th>Gegner Ø</th></tr></thead><tbody>
        ${s.opponents.map(o => `<tr><td>${esc(o.name)}</td><td class="num">${o.won} / ${o.games}</td><td class="num">${de(o.avg)}</td><td class="num">${de(o.oppAvg)}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="card stack"><h2>Alle Spiele</h2><div class="tscroll"><table><thead><tr><th>Datum</th><th>Gegner</th><th>Ergebnis</th><th>Ø</th></tr></thead><tbody>${gameRows(all ? list : list.slice(0, 10))}</tbody></table></div>
        ${!all && list.length > 10 ? `<button type="button" class="btn" id="more">Alle ${list.length} anzeigen</button>` : ''}</div>`}
      <div class="row"><p class="small mut" style="flex:1;min-width:200px">Nur auf diesem Gerät gespeichert, zählt nicht zur Turnierstatistik.</p><button type="button" class="btn ghost small danger" id="clr">Verlauf löschen</button></div>`;
    const tr = main.querySelector('#trend'); if (tr) tr.innerHTML = trend(list, tr.clientWidth);
    bindGames(main, games);
    const ch = (id, fn) => { const e = main.querySelector('#' + id); if (e) e.onchange = () => { fn(e.value); draw(); }; };
    ch('fo', v => { opp = v; }); ch('fm', v => { mode = v; }); ch('me', v => { meId = v; on.me(v); });
    const m = main.querySelector('#more'); if (m) m.onclick = () => { all = true; draw(); };
    main.querySelector('#clr').onclick = on.clear;
  };
  draw();
  return {setPlayers(p) { players = p; draw(); }, redraw: draw};
}
