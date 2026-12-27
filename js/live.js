/* =========================================================================
   Live-Ansicht für Besucher (Handy): live.html?t=<Turnier>[&tab=…][&board=N]
   Bereiche: Live (alle Scheiben oder eine), Mein Spieler, Turnierbaum, Statistik, Ergebnisse
   ========================================================================= */
import {isConfigured, errText, api} from './db.js';
import {watchConnection} from './ui/connection.js';
import {esc, fmtDate, modal} from './ui/common.js';
import {createLive, boardsView, rankings, totals, standings, entryName, roundOf} from './live-data.js';
import {liveCard} from './ui/live-card.js';
import {renderBracket, viewFromDb, matchLabel, drawBracketLines} from './ui/bracket-view.js';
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
// Turnierbaum am Handy: Runden-Ansicht (Standard) oder Gesamtbaum mit Zoom
let treeView = 'runden', treeBr = null, treeRound = null, treeQ = '', treeZoom = 1, lastRoundShown = null, refocusQ = false;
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
  refocusQ = !!(document.activeElement && document.activeElement.matches && document.activeElement.matches('[data-tq]'));
  // Chip-Leiste der Runden behält ihre Position bei Aktualisierungen
  const chipX = (app.querySelector('.chips.rounds') || {}).scrollLeft || 0;
  const tabs = [['live', 'Live'], ['spieler', 'Mein Spieler'], ['baum', 'Turnierbaum'], ['statistik', 'Statistik'], ['ergebnisse', 'Ergebnisse']];
  // Vor „Turnier starten“ zeigen die Zuschauer-Handys keine Paarungen – die Auslosung kommt zuerst auf der Leinwand
  const pre = !['running', 'finished'].includes(t.status);
  app.innerHTML = pre ? `<header class="lv-head"><div class="row"><div class="logo sm"></div><div><b>${esc(t.name)}</b><div class="small mut">${fmtDate(t.event_date)}</div></div></div></header>
    <main class="lv-main">${secPre(S)}</main>` : `<header class="lv-head"><div class="row"><div class="logo sm"></div><div><b>${esc(t.name)}</b><div class="small mut">${fmtDate(t.event_date)}${t.status === 'running' ? ' · <span class="live-dot">live</span>' : t.status === 'finished' ? ' · beendet' : ''}</div></div></div>
      <nav class="lv-tabs">${tabs.map(([k, l]) => `<button class="${k === tab ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</nav></header>
    <main class="lv-main">${({live: secLive, spieler: secPlayer, baum: secTree, statistik: secStats, ergebnisse: secResults}[tab] || secLive)(S)}</main>`;
  app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; setUrl(); render(); window.scrollTo(0, 0); });
  app.querySelectorAll('[data-board]').forEach(b => b.onclick = () => { boardFilter = b.dataset.board ? +b.dataset.board : null; setUrl(); render(); });
  app.querySelectorAll('[data-stat]').forEach(b => b.onclick = () => { statKey = b.dataset.stat; render(); });
  if (app.querySelector('.bracket')) drawBracketLines(app);
  const myS = app.querySelector('[data-my]'); if (myS) myS.onchange = () => { setMy(myS.value || null, myS.value ? entryName(S, myS.value) : ''); render(); window.scrollTo(0, 0); };
  app.querySelectorAll('[data-opp]').forEach(b => b.onclick = () => openOpponent(S, getMy(S), b.dataset.opp));
  app.querySelectorAll('[data-tview]').forEach(b => b.onclick = () => { treeView = b.dataset.tview; render(); });
  app.querySelectorAll('[data-tbr]').forEach(b => b.onclick = () => { treeBr = b.dataset.tbr; treeRound = null; render(); });
  app.querySelectorAll('[data-tround]').forEach(b => b.onclick = () => { treeRound = b.dataset.tround; render(); });
  const tz = app.querySelector('[data-tzoom]');
  if (tz) tz.oninput = () => { treeZoom = +tz.value / 100; const t = app.querySelector('.card.tree'); if (t) t.style.zoom = treeZoom; };
  const tq = app.querySelector('[data-tq]');
  if (tq) {
    tq.oninput = () => { treeQ = tq.value; render(); };
  }
  // gewählte Runde in der Chip-Leiste sichtbar machen – nur wenn sie sich geändert hat (sonst springt die Seite)
  const onRound = app.querySelector('.chips.rounds button.on');
  if (onRound && onRound.dataset.tround !== lastRoundShown) { lastRoundShown = onRound.dataset.tround; const row = onRound.parentElement; row.scrollLeft = onRound.offsetLeft - (row.clientWidth - onRound.clientWidth) / 2; }
  { const r = app.querySelector('.chips.rounds'); if (r && onRound && onRound.dataset.tround === lastRoundShown && r.scrollLeft === 0 && chipX) r.scrollLeft = chipX; }
  if (refocusQ) { const n = app.querySelector('[data-tq]'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }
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
const BRN = {W: 'Winner-Bracket', L: 'Loser-Bracket', GF: 'Finale', P3: 'Platz 3'};
function secTree(S) {
  if (!S.matches.length) return `<div class="card mut">Die Auslosung steht noch aus.</div>`;
  const names = Object.fromEntries(S.entries.map(e => [e.id, e.name]));
  const boards = Object.fromEntries(S.boards.map(b => [b.id, b.number]));
  const views = viewFromDb(S.rounds, S.matches, names, boards);
  const switcher = `<div class="tv-switch"><button data-tview="runden" class="${treeView === 'runden' ? 'on' : ''}">Runden</button><button data-tview="baum" class="${treeView === 'baum' ? 'on' : ''}">Gesamtbaum</button></div>`;
  if (treeView === 'baum') {
    return `${switcher}<div class="tz-row"><span class="small mut">Größe</span><input type="range" min="35" max="100" step="5" value="${Math.round(treeZoom * 100)}" data-tzoom aria-label="Größe des Turnierbaums"></div>
      <div class="card tree" style="zoom:${treeZoom}">${renderBracket(S.rounds, views, {clickable: true})}</div>
      <p class="small mut" style="padding:0 4px">Seitlich wischen, um alle Runden zu sehen. Spiel antippen = Spielzusammenfassung.</p>`;
  }
  const vByKey = Object.fromEntries(views.map(v => [v.key, v]));
  const mByKey = Object.fromEntries(S.matches.map(m => [m.key, m]));
  const real = m => m.status !== 'bye' && m.status !== 'skipped';
  const brs = ['W', 'L', 'GF', 'P3'].filter(b => S.rounds.some(r => r.bracket === b && S.matches.some(m => m.round_id === r.id && real(m))));
  const active = r => S.matches.some(m => m.round_id === r.id && ['ready', 'queued', 'live'].includes(m.status));
  const roundsOf = b => S.rounds.filter(r => r.bracket === b && S.matches.some(m => m.round_id === r.id && real(m))).sort((x, y) => x.sort - y.sort);
  if (!brs.includes(treeBr)) treeBr = (brs.find(b => roundsOf(b).some(active)) || brs[0]);
  const rs = roundsOf(treeBr);
  if (!rs.some(r => r.id === treeRound)) treeRound = (rs.find(active) || rs.filter(r => S.matches.some(m => m.round_id === r.id && m.status === 'done')).pop() || rs[0] || {}).id;
  const q = treeQ.trim().toLowerCase();
  // Welche Spiele zeigen: bei Suche alle Spiele dieses Namens, sonst die gewählte Runde
  const list = q
    ? S.matches.filter(m => real(m) && [m.entry_a, m.entry_b].some(id => id && (names[id] || '').toLowerCase().includes(q)))
        .sort((x, y) => (S.rounds.find(r => r.id === x.round_id)?.sched ?? 0) - (S.rounds.find(r => r.id === y.round_id)?.sched ?? 0))
    : S.matches.filter(m => m.round_id === treeRound && real(m)).sort((x, y) => x.position - y.position);
  const card = cardKit(S, {q, showRound: !!q});
  return `${switcher}
    <input class="tq" type="search" placeholder="Spieler suchen – zeigt alle seine Spiele" value="${esc(treeQ)}" data-tq>
    ${q ? '' : `${brs.length > 1 ? `<div class="chips">${brs.map(b => `<button class="${b === treeBr ? 'on' : ''}" data-tbr="${b}">${BRN[b] || b}</button>`).join('')}</div>` : ''}
    <div class="chips rounds">${rs.map(r => `<button class="${r.id === treeRound ? 'on' : ''} ${active(r) ? 'act' : ''}" data-tround="${r.id}">${esc(r.name)}</button>`).join('')}</div>`}
    <div class="rm-list">${list.length ? list.map(card).join('') : `<div class="card mut">${q ? 'Kein Spiel mit diesem Namen.' : 'Keine Spiele in dieser Runde.'}</div>`}</div>
    <p class="small mut" style="padding:0 4px">Spiel antippen = Spielzusammenfassung. Unter jedem offenen Spiel steht, gegen wen Sieger${S.rounds.some(r => r.bracket === 'L') ? ' bzw. Verlierer' : ''} als Nächstes spielt.</p>`;
}

/* ---------- Vor dem Turnierstart ---------- */
function secPre(S) {
  const es = S.entries.filter(e => !e.withdrawn).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const ci = es.filter(e => e.checked_in).length;
  return `<div class="card pre-card"><b class="pre-big">Gleich geht's los!</b>
      <p>${S.matches.length ? 'Die Auslosung wird gleich auf der Leinwand gezeigt.' : 'Check-in läuft – die Auslosung folgt auf der Leinwand.'}</p>
      <p class="small mut">Sobald das Turnier startet, siehst du hier den Turnierbaum, deine Spiele unter „Mein Spieler“ und alle Spielstände live. Diese Seite aktualisiert sich von selbst.</p></div>
    ${es.length ? `<h3 class="my-h">${es.length} Startplätze${ci ? ` · ${ci} eingecheckt` : ''}</h3>
    <div class="card pre-list">${es.map(e => `<span class="${e.checked_in ? 'ci' : ''}">${esc(e.name)}</span>`).join('')}</div>` : ''}`;
}

/* ---------- Spielkarten (Turnierbaum-Runden und Mein Spieler) ---------- */
function cardKit(S, {q = '', showRound = false, me = null} = {}) {
  const names = Object.fromEntries(S.entries.map(e => [e.id, e.name]));
  const boards = Object.fromEntries(S.boards.map(b => [b.id, b.number]));
  const vByKey = Object.fromEntries(viewFromDb(S.rounds, S.matches, names, boards).map(v => [v.key, v]));
  const mByKey = Object.fromEntries(S.matches.map(m => [m.key, m]));
  const other = (m, slot) => { const v = vByKey[m.key]; if (!v) return ''; const o = slot === 'a' ? v.b : v.a; return o.name || o.hint || 'offen'; };
  const next = m => {
    if (m.status === 'done') return '';
    const out = [];
    if (m.winner_to_key && mByKey[m.winner_to_key]) out.push(`<span>Sieger → <b>${esc(matchLabel(m.winner_to_key))}</b> gegen ${esc(other(mByKey[m.winner_to_key], m.winner_to_slot))}</span>`);
    if (m.loser_to_key && mByKey[m.loser_to_key]) out.push(`<span>Verlierer → <b>${esc(matchLabel(m.loser_to_key))}</b> gegen ${esc(other(mByKey[m.loser_to_key], m.loser_to_slot))}</span>`);
    return out.length ? `<div class="rm-next">${out.join('')}</div>` : '';
  };
  const st = v => v.status === 'live' ? `<span class="rm-st live"><i class="ldot"></i>LIVE · Scheibe ${v.board || '–'}</span>`
    : v.status === 'queued' ? `<span class="rm-st call">aufgerufen · Scheibe ${v.board || '–'}</span>`
    : v.status === 'ready' ? '<span class="rm-st">wartet</span>' : v.status === 'done' ? '<span class="rm-st done">beendet</span>' : '<span class="rm-st">offen</span>';
  const side = (m, v, s) => {
    const x = v[s], sc = x.score != null && x.score !== '' ? x.score : (x.legs != null ? x.legs : '');
    const hit = (q && x.name && x.name.toLowerCase().includes(q)) || (me && m['entry_' + s] === me);
    return `<div class="rm-row ${x.win ? 'win' : v.status === 'done' ? 'lose' : ''} ${hit ? 'hit' : ''}"><span class="${x.name ? '' : 'ph'}">${esc(x.name || x.hint || 'offen')}</span>
      <b>${sc}${x.setMode && x.legs != null && x.score !== '' ? `<small>${x.legs}</small>` : ''}</b></div>`;
  };
  return m => {
    const v = vByKey[m.key]; if (!v) return '';
    const rn = showRound ? `${esc(S.rounds.find(r => r.id === m.round_id)?.name || '')} · ` : '';
    return `<div class="rm card ${v.status}" data-match="${esc(m.key)}"><div class="rm-head"><span>${rn}${esc(matchLabel(m.key))}</span>${st(v)}</div>
      ${side(m, v, 'a')}${side(m, v, 'b')}${next(m)}</div>`;
  };
}

/* ---------- Mein Spieler ---------- */
const MY_KEY = () => 'dart-my:' + TID;
// gespeichert als „id|Name“ – findet den Spieler auch wieder, falls sich die ID ändert (z. B. nach Notfall-Import)
const getMy = (S = L && L.S) => {
  let v; try { v = localStorage.getItem(MY_KEY()); } catch { return null; }
  if (!v) return null;
  const [id, ...rest] = v.split('|'), nm = rest.join('|');
  if (!S || S.entries.some(e => e.id === id)) return id;
  const e = nm && S.entries.find(x => x.name === nm);
  return e ? e.id : null;
};
const setMy = (id, name = '') => { try { id ? localStorage.setItem(MY_KEY(), id + '|' + name) : localStorage.removeItem(MY_KEY()); } catch { /* privat */ } };
const realM = m => m.status !== 'bye' && m.status !== 'skipped';
const wl = P => `${P.won} ${P.won === 1 ? 'Sieg' : 'Siege'} · ${P.lost} ${P.lost === 1 ? 'Niederlage' : 'Niederlagen'}`;
const roundSched = (S, m) => { const r = S.rounds.find(x => x.id === m.round_id) || {}; return r.sched ?? r.sort ?? 0; };

/** Wer kann in diesem Platz (a/b) eines Spiels stehen? Steht er fest: er; sonst alle Kandidaten der zuführenden Spiele */
function slotCandidates(S, key, slot, me = null, depth = 0) {
  const m = S.matches.find(x => x.key === key);
  if (!m) return [];
  const id = m['entry_' + slot];
  if (id) return id === me ? [] : [id];
  if (m['bye_' + slot] || depth > 6) return [];
  const feeders = S.matches.filter(f => (f.winner_to_key === key && f.winner_to_slot === slot) || (f.loser_to_key === key && f.loser_to_slot === slot));
  const out = [];
  for (const f of feeders) {
    if (f.status === 'done' || f.status === 'skipped') continue;
    for (const s of ['a', 'b']) for (const c of slotCandidates(S, f.key, s, me, depth + 1)) if (!out.includes(c)) out.push(c);
  }
  return out.filter(c => c !== me);
}

/** Statistik eines Startplatzes (Werte wie in den Ranglisten) */
function playerStats(S, id) {
  const R = rankings(S, {all: true});
  const get = k => { const it = R[k].items.find(x => x.entry === id); return it ? it[k] : null; };
  const place = k => { const items = R[k].items.filter(x => !x.low && x[k] != null && x[k] !== 0); const i = items.findIndex(x => x.entry === id); return i < 0 ? null : {pos: i + 1, of: items.length}; };
  const fin = R.finishes.items.filter(x => x.entry === id).map(x => x.finishes);
  const ms = S.matches.filter(m => m.status === 'done' && (m.entry_a === id || m.entry_b === id) && m.entry_a && m.entry_b);
  return {R, get, place, fin, won: ms.filter(m => m.winner === id).length, lost: ms.filter(m => m.winner && m.winner !== id).length};
}
const STAT_ROWS = [['average', 'Average'], ['first9', 'First 9'], ['bestMatchAverage', 'Bester Spiel-Ø'], ['highest', 'Höchste Aufnahme'],
  ['n180', '180er'], ['n140', '140+'], ['n100', '100+'], ['bestLeg', 'Bestes Leg'], ['checkoutRate', 'Checkout-Quote']];
const fmtStat = (S, k, v) => v == null ? '–' : k === 'bestLeg' ? v + ' Darts' : k === 'checkoutRate' ? v.toFixed(1) + ' %' : ['average', 'first9', 'bestMatchAverage'].includes(k) ? (+v).toFixed(2) : v;

function secPlayer(S) {
  const entries = [...S.entries].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const me = getMy(S);
  const picker = `<label class="my-pick"><span class="small mut">Mein Spieler / Team</span><select data-my><option value="">– auswählen –</option>
    ${entries.map(e => `<option value="${e.id}" ${e.id === me ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select></label>`;
  if (!me) return `${picker}<div class="card mut">Wähle oben deinen Spieler bzw. dein Team. Dann siehst du hier deine Statistik, alle deine Spiele und dein nächstes Spiel mit möglichen Gegnern. Die Auswahl bleibt auf diesem Handy gespeichert.</div>`;
  const P = playerStats(S, me), name = entryName(S, me);
  const mine = S.matches.filter(m => realM(m) && (m.entry_a === me || m.entry_b === me));
  const prio = {live: 0, queued: 1, ready: 2, pending: 3};
  const open = mine.filter(m => m.status !== 'done').sort((x, y) => (prio[x.status] ?? 9) - (prio[y.status] ?? 9) || roundSched(S, x) - roundSched(S, y));
  const nxt = open[0];
  const out = !nxt && S.matches.length && S.matches.some(m => m.status !== 'done' && realM(m)) ? 'ausgeschieden' : !nxt && S.t.status === 'finished' ? 'Turnier beendet' : '';
  const oppChips = (ids, label) => ids.length ? `<div class="my-opps">${label ? `<span class="small mut">${label}</span>` : ''}${ids.map(id => `<button class="chip-opp" data-opp="${id}">${esc(entryName(S, id))}<i>Statistik</i></button>`).join('')}</div>` : '';
  let nextHtml = '';
  if (nxt) {
    const mySlot = nxt.entry_a === me ? 'a' : 'b', oSlot = mySlot === 'a' ? 'b' : 'a';
    const r = roundOf(S, nxt), board = (S.boards.find(b => b.id === nxt.board_id) || {}).number;
    const head = nxt.status === 'live' ? `<b class="my-st live"><i class="ldot"></i> Läuft gerade · Scheibe ${board || '–'}</b>`
      : nxt.status === 'queued' ? `<b class="my-st call">Aufgerufen – bitte an Scheibe ${board || '–'}</b>`
      : nxt.status === 'ready' ? '<b class="my-st">Wartet auf eine freie Scheibe</b>' : '<b class="my-st">Gegner steht noch nicht fest</b>';
    const opp = slotCandidates(S, nxt.key, oSlot, me);
    let after = '';
    if (nxt.status === 'live') {
      // ich komme in Platz „slot“ – Gegner steht im anderen Platz
      const path = (key, slot, lbl) => key ? `<div class="my-path"><b>${lbl} → ${esc(matchLabel(key))}</b>${oppChips(slotCandidates(S, key, slot === 'a' ? 'b' : 'a', me), 'möglicher Gegner:') || '<span class="small mut">Gegner noch offen</span>'}</div>` : '';
      after = path(nxt.winner_to_key, nxt.winner_to_slot, 'Bei Sieg') + (nxt.loser_to_key ? path(nxt.loser_to_key, nxt.loser_to_slot, 'Bei Niederlage') : '<div class="my-path small mut">Bei Niederlage ausgeschieden</div>');
    }
    nextHtml = `<h3 class="my-h">Nächstes Spiel</h3><div class="card my-next">${head}
      <div class="small mut">${esc(r.name || '')} · ${esc(matchLabel(nxt.key))}</div>
      ${oppChips(opp, nxt['entry_' + oSlot] ? 'Gegner:' : opp.length ? 'mögliche Gegner:' : '') || '<span class="small mut">Gegner noch offen</span>'}
      ${after}</div>`;
  } else if (out) nextHtml = `<div class="card mut">${out === 'ausgeschieden' ? `${esc(name)} ist ausgeschieden.` : 'Das Turnier ist beendet.'}</div>`;
  const kpi = STAT_ROWS.map(([k, l]) => { const pl = P.place(k); return `<div class="kpi"><b>${fmtStat(S, k, P.get(k))}</b><span>${l}${pl ? ` · Platz ${pl.pos}` : ''}</span></div>`; }).join('');
  const card = cardKit(S, {showRound: true, me});
  const list = [...mine].sort((x, y) => roundSched(S, x) - roundSched(S, y));
  return `${picker}
    <div class="card my-head"><b>${esc(name)}</b><span class="small mut">${wl(P)}${P.fin.length ? ` · Finishes: ${P.fin.slice(0, 5).join(', ')}` : ''}</span></div>
    ${nextHtml}
    <h3 class="my-h">Statistik</h3><div class="kpis my-kpis">${kpi}</div>
    <h3 class="my-h">Alle Spiele</h3><div class="rm-list">${list.length ? list.map(card).join('') : '<div class="card mut">Noch keine Spiele ausgelost.</div>'}</div>
    <p class="small mut" style="padding:0 4px">Gegner antippen = seine Statistik im Vergleich. Spiel antippen = Spielzusammenfassung.</p>`;
}

/** Statistik eines (möglichen) Gegners im Vergleich zum eigenen Spieler + bisherige Duelle in diesem Turnier */
function openOpponent(S, me, opp) {
  const A = playerStats(S, me), B = playerStats(S, opp);
  const rows = STAT_ROWS.map(([k, l]) => {
    const a = A.get(k), b = B.get(k), better = a == null || b == null || a === b ? 0 : (k === 'bestLeg' ? a < b : a > b) ? -1 : 1;
    return `<tr><td class="${better < 0 ? 'better' : ''}">${fmtStat(S, k, a)}</td><th>${l}</th><td class="${better > 0 ? 'better' : ''}">${fmtStat(S, k, b)}</td></tr>`;
  }).join('');
  const h2h = S.matches.filter(m => m.status === 'done' && [m.entry_a, m.entry_b].includes(me) && [m.entry_a, m.entry_b].includes(opp));
  const res = m => { const meA = m.entry_a === me, sets = (m.sets_a || m.sets_b) > 0; const x = sets ? [m.sets_a, m.sets_b] : [m.legs_total_a ?? m.legs_a, m.legs_total_b ?? m.legs_b]; return `${esc(roundOf(S, m).name || '')}: ${meA ? x[0] : x[1]} : ${meA ? x[1] : x[0]} ${m.winner === me ? '(gewonnen)' : '(verloren)'}`; };
  modal({title: entryName(S, opp), body: `<p class="small mut">${wl(B)}${B.fin.length ? ` · Finishes: ${B.fin.slice(0, 5).join(', ')}` : ''}</p>
    <table class="my-cmp"><thead><tr><th>${esc(entryName(S, me))}</th><th></th><th>${esc(entryName(S, opp))}</th></tr></thead><tbody>${rows}</tbody></table>
    ${h2h.length ? `<p class="small"><b>Bisher in diesem Turnier:</b><br>${h2h.map(res).join('<br>')}</p>` : ''}`,
    buttons: [{label: 'Schließen', value: null, primary: true}]});
}

/* ---------- Statistik ---------- */
function secStats(S) {
  const R = rankings(S, {all: true}), T = totals(S);
  const keys = Object.keys(R).filter(k => k !== 'checkoutRate' || R[k].items.length);
  const key = R[statKey] ? statKey : 'average', cur = R[key];
  return `<div class="kpis"><div class="kpi"><b>${T.done}</b><span>Spiele</span></div><div class="kpi"><b>${T.n180}</b><span>180er</span></div>
      <div class="kpi"><b>${T.avg ? T.avg.toFixed(1) : '–'}</b><span>Ø Turnier</span></div><div class="kpi"><b>${T.visits}</b><span>Aufnahmen</span></div></div>
    <div class="chips">${keys.map(k => `<button class="${k === key ? 'on' : ''}" data-stat="${k}">${esc(R[k].title)}</button>`).join('')}</div>
    <div class="card"><h3 style="margin-top:0">${esc(cur.title)}${cur.note ? ` <span class="small mut">(${esc(cur.note)})</span>` : ''}</h3>
      ${cur.items.length ? `<ol class="rank">${cur.items.map((x, i) => `${x.low && !cur.items[i - 1]?.low ? `<li class="rank-sep">${esc(cur.note ? 'noch nicht gewertet (' + cur.note.replace(/^ab/, 'unter') + ')' : 'noch nicht gewertet')}</li>` : ''}<li class="${x.low ? 'low' : ''}"><span>${esc(x.name)}</span><b>${x[key] == null ? '–' : cur.fmt(x[key])}</b></li>`).join('')}</ol>`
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
