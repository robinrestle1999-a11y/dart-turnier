/* =========================================================================
   Live-Ansicht für Besucher (Handy): live.html?t=<Turnier>[&tab=…][&board=N]
   Bereiche: Live (alle Scheiben oder eine), Turnierbaum, Statistik, Ergebnisse
   ========================================================================= */
import {isConfigured, errText, api} from './db.js';
import {watchConnection} from './ui/connection.js';
import {esc, fmtDate} from './ui/common.js';
import {createLive, boardsView, rankings, totals, standings, entryName, roundOf} from './live-data.js';
import {liveCard} from './ui/live-card.js';
import {renderBracket, viewFromDb} from './ui/bracket-view.js';
import {setupFullscreen} from './ui/fullscreen.js';
import {setupHelp} from './ui/help.js';
import {themeKeeper} from './ui/theme.js';
import {openSummary} from './ui/match-summary.js';
setupHelp({context: () => 'live', position: 'bottom'});
setupFullscreen({auto: false});

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
let TID = params.get('t');
let tab = params.get('tab') || 'live';
let boardFilter = params.get('board') ? +params.get('board') : null;
let statKey = 'average';
let L, keepTheme = () => {};

async function start() {
  if (!isConfigured()) return msg('Nicht eingerichtet', 'Die App ist noch nicht mit der Datenbank verbunden.');
  if (!TID && params.get('id')) {
    try { TID = await (await api()).publicTournamentId(params.get('id')); } catch { TID = null; }
    if (!TID) return msg('Turnier nicht gefunden', 'Kein öffentliches Turnier mit dieser ID.');
  }
  if (!TID) return msg('Kein Turnier gewählt', 'Bitte den QR-Code für Besucher scannen oder auf der Startseite die Turnier-ID eingeben.');
  try { L = await createLive(TID, render, {realtime: false}); const db = await api(); watchConnection({ping: () => db.ping(), onBack: () => L.reload()}); keepTheme = themeKeeper(() => db.getLogo(TID)); }
  catch (e) { return msg('Turnier nicht gefunden', /JSON object|0 rows|PGRST116/i.test(String(e.message)) ? 'Dieses Turnier gibt es nicht oder es ist nicht öffentlich.' : errText(e)); }
  render();
  // Abruf-Modus holt beim Zurückholen selbst die Änderungen; nur im Echtzeit-Modus komplett neu laden
  if (L.mode !== 'poll') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') L.reload(); });
}

function msg(title, text) {
  app.innerHTML = `<div class="center"><div class="card stack" style="max-width:420px;text-align:center"><div class="logo" style="margin:0 auto"></div><h2>${esc(title)}</h2><p class="mut">${esc(text)}</p></div></div>`;
}

function setUrl() {
  const u = new URLSearchParams({t: TID}); if (tab !== 'live') u.set('tab', tab); if (boardFilter) u.set('board', boardFilter);
  history.replaceState(null, '', '?' + u);
}

function render() {
  const S = L.S, t = S.t;
  keepTheme(t.theme);
  const scrollY = window.scrollY;
  const tabs = [['live', 'Live'], ['baum', 'Turnierbaum'], ['statistik', 'Statistik'], ['ergebnisse', 'Ergebnisse']];
  app.innerHTML = `<header class="lv-head"><div class="row"><div class="logo sm"></div><div><b>${esc(t.name)}</b><div class="small mut">${fmtDate(t.event_date)}${t.status === 'running' ? ' · <span class="live-dot">live</span>' : t.status === 'finished' ? ' · beendet' : ''}</div></div></div>
      <nav class="lv-tabs">${tabs.map(([k, l]) => `<button class="${k === tab ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</nav></header>
    <main class="lv-main">${({live: secLive, baum: secTree, statistik: secStats, ergebnisse: secResults}[tab] || secLive)(S)}</main>`;
  app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; setUrl(); render(); window.scrollTo(0, 0); });
  app.querySelectorAll('[data-board]').forEach(b => b.onclick = () => { boardFilter = b.dataset.board ? +b.dataset.board : null; setUrl(); render(); });
  app.querySelectorAll('[data-stat]').forEach(b => b.onclick = () => { statKey = b.dataset.stat; render(); });
  // Spielzusammenfassung: Klick auf ein Spiel im Turnierbaum oder in den Ergebnissen
  app.querySelectorAll('[data-match],[data-sum]').forEach(el => el.onclick = () => {
    const m = el.dataset.sum ? S.matches.find(x => x.id === el.dataset.sum) : S.matches.find(x => x.key === el.dataset.match);
    if (!m || !m.entry_a || !m.entry_b || !['done', 'live'].includes(m.status)) return;
    openSummary(m, {nameA: entryName(S, m.entry_a), nameB: entryName(S, m.entry_b), round: roundOf(S, m).name || '', loadVisits: async () => S.byMatch[m.id] || []});
  });
  window.scrollTo(0, scrollY);
}

/* ---------- Live ---------- */
function secLive(S) {
  if (!S.matches.length) return `<div class="card mut">Die Auslosung steht noch aus. Schau später wieder vorbei!</div>`;
  const all = boardsView(S);
  const shown = boardFilter ? all.filter(x => x.board.number === boardFilter) : all.filter(x => x.match);
  const rmap = Object.fromEntries(S.rounds.map(r => [r.id, r]));
  const next = S.matches.filter(m => m.status === 'ready').sort((a, b) => (rmap[a.round_id]?.sched ?? 0) - (rmap[b.round_id]?.sched ?? 0) || a.position - b.position).slice(0, 6);
  const done = S.matches.filter(m => m.status === 'done').sort((a, b) => (b.finished_at || '').localeCompare(a.finished_at || '')).slice(0, 5);
  return `
    <div class="chips"><button class="${boardFilter ? '' : 'on'}" data-board="">Alle Scheiben</button>${all.map(x => `<button class="${boardFilter === x.board.number ? 'on' : ''}" data-board="${x.board.number}">${x.board.number}</button>`).join('')}</div>
    ${shown.length ? `<div class="lc-grid">${shown.map(x => liveCard(S, x.board, x.match)).join('')}</div>`
      : `<div class="card mut">${S.t.status === 'finished' ? 'Das Turnier ist beendet – Ergebnisse unter „Ergebnisse“.' : 'Gerade läuft kein Spiel.'}</div>`}
    ${!boardFilter && next.length ? `<h3 class="lv-h">Als Nächstes</h3><div class="card list">${next.map(m => `<div class="li"><span>${esc(entryName(S, m.entry_a))} <span class="mut">–</span> ${esc(entryName(S, m.entry_b))}</span><small>${esc(roundOf(S, m).name || '')}</small></div>`).join('')}</div>` : ''}
    ${!boardFilter && done.length ? `<h3 class="lv-h">Zuletzt beendet</h3><div class="card list">${done.map(m => resultLine(S, m)).join('')}</div>` : ''}`;
}

function resultLine(S, m) {
  const sets = (m.sets_to_win || 0) > 0;
  const sc = sets ? `${m.sets_a}:${m.sets_b}` : `${m.legs_total_a}:${m.legs_total_b}`;
  const w = s => m.winner === m['entry_' + s] ? 'win' : '';
  return `<div class="li res" data-sum="${esc(m.id)}" role="button" tabindex="0" title="Spielzusammenfassung"><span class="${w('a')}">${esc(entryName(S, m.entry_a))}</span><b>${m.result_source === 'walkover' ? 'k.l.' : sc}</b><span class="${w('b')}">${esc(entryName(S, m.entry_b))}</span><small>${esc(roundOf(S, m).name || '')}</small></div>`;
}

/* ---------- Turnierbaum ---------- */
function secTree(S) {
  if (!S.matches.length) return `<div class="card mut">Die Auslosung steht noch aus.</div>`;
  const names = Object.fromEntries(S.entries.map(e => [e.id, e.name]));
  const boards = Object.fromEntries(S.boards.map(b => [b.id, b.number]));
  return `<div class="card tree">${renderBracket(S.rounds, viewFromDb(S.rounds, S.matches, names, boards), {clickable: true})}</div>
    <p class="small mut" style="padding:0 4px">Tipp: Ein beendetes oder laufendes Spiel antippen – dann erscheint die Spielzusammenfassung.</p>
    <p class="small mut" style="padding:0 4px">Seitlich wischen, um alle Runden zu sehen.</p>`;
}

/* ---------- Statistik ---------- */
function secStats(S) {
  const R = rankings(S), T = totals(S);
  const keys = Object.keys(R).filter(k => k !== 'checkoutRate' || R[k].items.length);
  const key = R[statKey] ? statKey : 'average', cur = R[key];
  return `<div class="kpis"><div class="kpi"><b>${T.done}</b><span>Spiele</span></div><div class="kpi"><b>${T.n180}</b><span>180er</span></div>
      <div class="kpi"><b>${T.avg ? T.avg.toFixed(1) : '–'}</b><span>Ø Turnier</span></div><div class="kpi"><b>${T.visits}</b><span>Aufnahmen</span></div></div>
    <div class="chips">${keys.map(k => `<button class="${k === key ? 'on' : ''}" data-stat="${k}">${esc(R[k].title)}</button>`).join('')}</div>
    <div class="card"><h3 style="margin-top:0">${esc(cur.title)}${cur.note ? ` <span class="small mut">(${esc(cur.note)})</span>` : ''}</h3>
      ${cur.items.length ? `<ol class="rank">${cur.items.map(x => `<li><span>${esc(x.name)}</span><b>${cur.fmt(x[key])}</b></li>`).join('')}</ol>`
        : '<p class="mut">Noch keine Daten.</p>'}</div>
    <p class="small mut" style="padding:0 4px">Statistik je Startplatz (Teams zählen gemeinsam). Spiele, deren Ergebnis von Hand eingetragen wurde, fließen nicht ein.</p>`;
}

/* ---------- Ergebnisse ---------- */
function secResults(S) {
  if (!S.matches.length) return `<div class="card mut">Noch keine Ergebnisse.</div>`;
  const st = standings(S).filter(p => p.out || S.t.status === 'finished');
  const done = S.matches.filter(m => m.status === 'done');
  const byRound = S.rounds.map(r => ({r, ms: done.filter(m => m.round_id === r.id).sort((a, b) => a.position - b.position)})).filter(x => x.ms.length).reverse();
  return `${st.length ? `<h3 class="lv-h">${S.t.status === 'finished' ? 'Endstand' : 'Bereits ausgeschieden'}</h3>
      <div class="card"><table class="tbl"><tbody>${st.map(p => `<tr><td style="width:60px"><b>${p.place}.</b></td><td>${esc(p.name)}</td></tr>`).join('')}</tbody></table></div>` : ''}
    ${byRound.map(x => `<h3 class="lv-h">${esc(x.r.name)}</h3><div class="card list">${x.ms.map(m => resultLine(S, m)).join('')}</div>`).join('')}
    ${!done.length ? '<div class="card mut">Noch kein Spiel beendet.</div>' : ''}`;
}

start();
