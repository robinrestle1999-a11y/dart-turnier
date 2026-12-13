/* =========================================================================
   TV-Ansicht (Vollbild im Vereinsheim): tv.html?t=<Turnier>
   Optionen: &board=N  nur eine Scheibe groß
             &slides=live,next,baum,stats  Auswahl/Reihenfolge der Folien
             &sec=15  Sekunden je Folie
   ========================================================================= */
import {isConfigured, errText, api} from './db.js';
import {esc, appUrl, qrSvg} from './ui/common.js';
import {createLive, boardsView, rankings, totals, standings, entryName, roundOf} from './live-data.js';
import {liveCard} from './ui/live-card.js';
import {renderBracket, viewFromDb} from './ui/bracket-view.js';

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
let TID = params.get('t');
const BOARD = params.get('board') ? +params.get('board') : null;
const SLIDES = (params.get('slides') || 'live,next,baum,stats').split(',').filter(Boolean);
const SEC = Math.max(5, +(params.get('sec') || 15));
let L, slide = 0, qr = '';

async function start() {
  if (!isConfigured()) return msg('Nicht eingerichtet.');
  if (!TID && params.get('id')) { try { TID = await (await api()).publicTournamentId(params.get('id')); } catch { TID = null; } }
  if (!TID) return msg('tv.html?id=<Turnier-ID> aufrufen (Link in der Turnierleitung).');
  try { L = await createLive(TID, () => paint(false)); } catch (e) { return msg(errText(e)); }
  try { qr = await qrSvg(appUrl('live.html', {t: TID}), 4); } catch { qr = ''; }
  paint(true);
  if (!BOARD) setInterval(() => { slide = (slide + 1) % SLIDES.length; paint(true); }, SEC * 1000);
  setInterval(() => { const c = document.getElementById('clock'); if (c) c.textContent = clock(); }, 10000);
  document.addEventListener('keydown', e => { if (e.key === 'f') document.documentElement.requestFullscreen?.(); });
  app.addEventListener('dblclick', () => document.documentElement.requestFullscreen?.());
}

const msg = t => { app.innerHTML = `<div class="center"><h1>${esc(t)}</h1></div>`; };
const clock = () => new Date().toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'});

function paint(anim) {
  const S = L.S;
  const kind = BOARD ? 'board' : SLIDES[slide];
  const body = {live: slideLive, next: slideNext, baum: slideTree, stats: slideStats, board: slideBoard}[kind] || slideLive;
  app.innerHTML = `<div class="tv ${anim ? 'fade' : ''}">
    <header class="tv-head"><div class="logo"></div><h1>${esc(S.t.name)}</h1><div class="spacer"></div>
      ${!BOARD ? `<div class="tv-dots">${SLIDES.map((_, i) => `<i class="${i === slide ? 'on' : ''}"></i>`).join('')}</div>` : ''}
      <b id="clock">${clock()}</b></header>
    <main class="tv-main">${body(S)}</main>
    ${qr ? `<aside class="tv-qr">${qr}<span>Live am Handy</span></aside>` : ''}
  </div>`;
  if (kind === 'baum') fitTree();
}

function slideLive(S) {
  const bv = boardsView(S);
  if (!S.matches.length) return `<div class="tv-big mut">Gleich geht's los – die Auslosung steht noch aus.</div>`;
  if (S.t.status === 'finished') return slideFinal(S);
  const cols = bv.length <= 4 ? 2 : bv.length <= 6 ? 3 : 4;
  return `<h2 class="tv-title">Live an den Scheiben</h2><div class="tv-grid" style="grid-template-columns:repeat(${cols},1fr)">${bv.map(x => liveCard(S, x.board, x.match)).join('')}</div>`;
}

function slideBoard(S) {
  const x = boardsView(S).find(v => v.board.number === BOARD);
  if (!x) return `<div class="tv-big">Scheibe ${BOARD} gibt es nicht.</div>`;
  return `<div class="tv-single">${liveCard(S, x.board, x.match)}</div>`;
}

function slideNext(S) {
  const rmap = Object.fromEntries(S.rounds.map(r => [r.id, r]));
  const queued = S.matches.filter(m => m.status === 'queued');
  const next = S.matches.filter(m => m.status === 'ready').sort((a, b) => (rmap[a.round_id]?.sched ?? 0) - (rmap[b.round_id]?.sched ?? 0) || a.position - b.position).slice(0, 8);
  const done = S.matches.filter(m => m.status === 'done').sort((a, b) => (b.finished_at || '').localeCompare(a.finished_at || '')).slice(0, 8);
  const bno = id => (S.boards.find(b => b.id === id) || {}).number;
  const line = m => `<div class="tv-li"><span>${esc(entryName(S, m.entry_a))}</span><em>–</em><span>${esc(entryName(S, m.entry_b))}</span><small>${esc(roundOf(S, m).name || '')}</small></div>`;
  const res = m => { const s = (m.sets_to_win || 0) > 0 ? `${m.sets_a}:${m.sets_b}` : `${m.legs_total_a}:${m.legs_total_b}`;
    return `<div class="tv-li"><span class="${m.winner === m.entry_a ? 'win' : ''}">${esc(entryName(S, m.entry_a))}</span><em>${m.result_source === 'walkover' ? 'k.l.' : s}</em><span class="${m.winner === m.entry_b ? 'win' : ''}">${esc(entryName(S, m.entry_b))}</span><small>${esc(roundOf(S, m).name || '')}</small></div>`; };
  return `<div class="tv-2col">
    <section><h2 class="tv-title">Aufgerufen &amp; als Nächstes</h2>
      ${queued.map(m => `<div class="tv-li call"><b class="tv-bno">${bno(m.board_id)}</b><span>${esc(entryName(S, m.entry_a))}</span><em>–</em><span>${esc(entryName(S, m.entry_b))}</span></div>`).join('')}
      ${next.map(line).join('') || (!queued.length ? '<p class="mut">Keine wartenden Spiele.</p>' : '')}</section>
    <section><h2 class="tv-title">Letzte Ergebnisse</h2>${done.map(res).join('') || '<p class="mut">Noch keine Ergebnisse.</p>'}</section></div>`;
}

function slideTree(S) {
  if (!S.matches.length) return `<div class="tv-big mut">Die Auslosung steht noch aus.</div>`;
  const names = Object.fromEntries(S.entries.map(e => [e.id, e.name]));
  const boards = Object.fromEntries(S.boards.map(b => [b.id, b.number]));
  return `<div class="tv-tree" id="tree">${renderBracket(S.rounds, viewFromDb(S.rounds, S.matches, names, boards))}</div>`;
}

function fitTree() {
  const box = document.getElementById('tree'); if (!box) return;
  const inner = box.firstElementChild;
  const s = Math.min(box.clientWidth / inner.scrollWidth, box.clientHeight / inner.scrollHeight, 1.6);
  inner.style.transform = `scale(${s})`; inner.style.transformOrigin = 'top left';
}

function slideStats(S) {
  const R = rankings(S), T = totals(S);
  const cards = ['average', 'highestFinish', 'n180', 'highest', 'bestLeg', 'bestMatchAverage'].map(k => R[k]).filter(c => c.items.length);
  return `<div class="tv-kpis"><div><b>${T.done}</b><span>Spiele</span></div><div><b>${T.n180}</b><span>180er</span></div><div><b>${T.avg ? T.avg.toFixed(1) : '–'}</b><span>Ø Turnier</span></div></div>
    ${cards.length ? `<div class="tv-ranks">${cards.slice(0, 6).map(c => `<section><h3>${esc(c.title)}</h3><ol>${c.items.slice(0, 5).map((x, i) =>
      `<li class="${i === 0 ? 'first' : ''}"><span>${esc(x.name)}</span><b>${c.fmt(x[Object.keys(R).find(k => R[k] === c)])}</b></li>`).join('')}</ol></section>`).join('')}</div>`
      : '<div class="tv-big mut">Statistiken erscheinen, sobald gespielt wird.</div>'}`;
}

function slideFinal(S) {
  const st = standings(S).slice(0, 8);
  const p = n => st.filter(x => x.place === n).map(x => esc(x.name)).join(' / ');
  return `<div class="tv-podium"><h2 class="tv-title">Endstand</h2>
    <div class="pod"><div class="p2"><span>2</span><b>${p(2)}</b></div><div class="p1"><span>🏆</span><b>${p(1)}</b></div><div class="p3"><span>3</span><b>${p(3)}</b></div></div>
    <ol class="tv-rest">${st.filter(x => x.place > 3).map(x => `<li><span>${x.place}.</span> ${esc(x.name)}</li>`).join('')}</ol></div>`;
}

window.addEventListener('resize', () => { if (document.getElementById('tree')) fitTree(); });
start();
