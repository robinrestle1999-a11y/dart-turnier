/* =========================================================================
   Hallen-Bildschirm (großer TV an der Wand): tv.html?t=<Turnier> bzw. ?id=<Turnier-ID>
   Was angezeigt wird, steuert die Turnierleitung (Turnier › Hallen-Bildschirm):
     auto     Turnierbetrieb – links im Wechsel laufende Spiele / aktuelle Runden, rechts Aufrufe
     queue    Warteschlange – wer an welche Scheibe muss, wer gleich dran ist
     stage    Bühne – ein Spiel groß mit direktem Vergleich (z. B. Finale)
     stats    Ranglisten
     message  Ansage (freier Text)
   Optional: &mode=… erzwingt eine Ansicht am Gerät (ohne Fernsteuerung), &sec=15 Wechselzeit.
   Ausgelegt auf ca. 80" in 5–15 m Entfernung: wenig Inhalt, sehr große Schrift.
   ========================================================================= */
import {isConfigured, errText, api} from './db.js';
import {esc, appUrl, qrSvg} from './ui/common.js';
import {themeKeeper} from './ui/theme.js';
import {createLive, rankings, standings, entryName, roundOf, liveState, walkons} from './live-data.js';
import {checkout} from './engine/x01.js';
import {formatLabel} from './engine/bracket.js';
import {renderBracket, viewFromDb} from './ui/bracket-view.js';
import {setupFullscreen} from './ui/fullscreen.js';
import {createDrawShow} from './tv-draw.js';
import {watchConnection} from './ui/connection.js';
setupFullscreen({hideIdle: 4000});

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
let TID = params.get('t');
const FORCE = params.get('mode');
const SEC = Math.max(6, +(params.get('sec') || 15));
let L, qr = '', tick = 0, lastMode = null, keepTheme = () => {};
const drawShow = createDrawShow();

async function start() {
  if (!isConfigured()) return msg('Nicht eingerichtet.');
  if (!TID && params.get('id')) { try { TID = await (await api()).publicTournamentId(params.get('id')); } catch { TID = null; } }
  if (!TID) return msg('Hallen-Bildschirm: Link aus der Turnierleitung öffnen (Turnier › Hallen-Bildschirm).');
  try { L = await createLive(TID, () => paint(false)); } catch (e) { return msg(errText(e)); }
  { const db = await api(); watchConnection({ping: () => db.ping(), onBack: () => L.reload(), variant: 'conn-tv'}); keepTheme = themeKeeper(() => db.getLogo(TID)); }
  try { qr = await qrSvg(appUrl('live.html', {t: TID}), 4); } catch { qr = ''; }
  paint(true);
  setInterval(() => { tick++; paint(true); }, SEC * 1000);
  setInterval(() => { const c = document.getElementById('clock'); if (c) c.textContent = clock(); }, 10000);
  document.addEventListener('keydown', e => { if (e.key === 'f') document.documentElement.requestFullscreen?.(); });
  app.addEventListener('dblclick', () => document.documentElement.requestFullscreen?.());
}

const msg = t => { app.innerHTML = `<div class="center"><h1 style="font-size:4vh">${esc(t)}</h1></div>`; };
const clock = () => new Date().toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'});
const screen = () => FORCE ? {mode: FORCE} : (L.S.t.screen || {mode: 'auto'});

function paint(rotate) {
  const S = L.S, sc = screen();
  keepTheme(S.t.theme);
  if (sc.mode !== lastMode) { tick = 0; if (lastMode === 'draw') drawShow.stop(); lastMode = sc.mode; }
  if (sc.mode === 'draw') {
    const head = `<header class="h-head"><div class="logo"></div><h1>${esc(S.t.name)}</h1><div class="spacer"></div><b id="clock">${clock()}</b></header>`;
    if (!S.matches.length) { app.innerHTML = `<div class="h">${head}<main class="h-main">${waitScreen(S, 'Auslosung')}</main></div>`; return; }
    drawShow.update(app, S, sc, head, qr ? `<aside class="h-qr">${qr}<span>Live am Handy</span></aside>` : '');
    return;
  }
  let body;
  if (S.t.status === 'finished' && sc.mode === 'auto') body = podium(S);
  else body = ({queue, stage, stats, message}[sc.mode] || auto)(S, sc);
  app.innerHTML = `<div class="h ${rotate ? 'fade' : ''}">
    <header class="h-head"><div class="logo"></div><h1>${esc(S.t.name)}</h1><div class="spacer"></div><b id="clock">${clock()}</b></header>
    <main class="h-main">${body}</main>
    ${qr && sc.mode !== 'stage' && S.matches.length ? `<aside class="h-qr">${qr}<span>Live am Handy</span></aside>` : ''}
  </div>`;
  const tree = document.getElementById('htree'); if (tree) fit(tree);
  watchVisits(S, sc);
}

/* ---------- Warten auf den Turnierbaum ---------- */
function waitScreen(S, title) {
  const act = S.entries.filter(e => !e.withdrawn), ci = act.filter(e => e.checked_in).length;
  const info = act.length ? `${act.length} Startplätze angemeldet${ci ? ` · ${ci} eingecheckt` : ''}` : 'Noch keine Startplätze angemeldet';
  return `<div class="h-wait">
    <div class="h-big">${esc(title)}<small>${S.t.status === 'draft' || S.t.status === 'checkin' ? 'Check-in läuft – die Auslosung folgt.' : 'Die Auslosung folgt in Kürze.'}</small></div>
    ${qr ? `<div class="h-wait-qr">${qr}<span>Live am Handy verfolgen</span></div>` : ''}
    <p class="h-wait-info">${esc(info)} · noch kein Turnierbaum</p>
  </div>`;
}

/* ---------- Letzter Wurf: Einblendung ---------- */
const visitText = v => v.bust ? 'überworfen' : v.checkout ? `${v.score} Check` : String(v.score);
const seen = new Set();
let primed = false, popTimer;
/** Neue Aufnahmen erkennen. Bühne: jede Aufnahme des gezeigten Spiels. Sonst: nur 180er. */
function watchVisits(S, sc) {
  const fresh = S.visits.filter(v => !seen.has(v.id));
  fresh.forEach(v => seen.add(v.id));
  if (!primed) { primed = true; return; }          // beim Laden nichts einblenden
  if (!fresh.length || S.t.status === 'finished' && sc.mode === 'auto') return;
  const sm = sc.mode === 'stage' ? stageMatch(S, sc) : null;
  const latest = arr => arr.sort((a, b) => a.seq_no - b.seq_no).pop();
  const own = sm && latest(fresh.filter(v => v.match_id === sm.id));
  if (own) return popup(S, sm, own, true);
  if (sc.mode === 'message') return;
  const big = latest(fresh.filter(v => !v.bust && v.score === 180));
  if (big) { const m = S.matches.find(x => x.id === big.match_id); if (m) popup(S, m, big, false); }
}

function popup(S, m, v, onStage) {
  const {st} = liveState(S, m);
  const name = entryName(S, m['entry_' + v.side]);
  const k = v.bust ? 'bust' : v.checkout ? 'out' : v.score === 180 ? 'max' : v.score >= 100 ? 'ton' : '';
  const title = v.bust ? 'Überworfen' : v.checkout ? 'Checkout' : v.score === 180 ? 'Maximum!' : v.score >= 140 ? 'Starke Aufnahme' : '';
  const sub = v.checkout ? (st.winner ? `${esc(name)} gewinnt das Spiel` : 'Leg gewonnen')
    : `Rest ${st.rest[v.side] ?? ''}${v.bust ? ' (bleibt)' : ''}`;
  let el = document.getElementById('hpop');
  if (!el) { el = document.createElement('div'); el.id = 'hpop'; document.body.appendChild(el); }
  el.className = `h-pop ${k}`;
  el.innerHTML = `<div class="h-popbox">
    <div class="h-popname">${esc(name)}${onStage ? '' : ` <span>· Scheibe ${bno(S, m.board_id) || '–'}</span>`}</div>
    <div class="h-popscore">${v.bust ? '✕' : v.score}</div>
    ${title ? `<div class="h-poptitle">${title}</div>` : ''}
    <div class="h-popsub">${sub}</div></div>`;
  void el.offsetWidth; el.classList.add('on');
  clearTimeout(popTimer);
  popTimer = setTimeout(() => el.classList.remove('on'), k === 'max' || k === 'out' ? 5000 : 3200);
}

/** Verlauf des aktuellen Legs je Spieler (Bühne) */
function legHistory(S, m) {
  const vs = [...(S.byMatch[m.id] || [])].sort((a, b) => a.seq_no - b.seq_no);
  if (!vs.length) return '';
  const cur = vs[vs.length - 1], leg = vs.filter(v => v.set_no === cur.set_no && v.leg_no === cur.leg_no);
  const chips = side => leg.filter(v => v.side === side).slice(-8).map(v =>
    `<span class="h-chip ${v.bust ? 'bust' : v.checkout ? 'out' : v.score === 180 ? 'max' : v.score >= 100 ? 'ton' : ''} ${v.id === cur.id ? 'new' : ''}">${v.bust ? '✕' : v.score}</span>`).join('') || '<span class="h-chip empty">–</span>';
  const name = side => esc(entryName(S, m['entry_' + side]));
  return `<div class="h-hist"><div class="h-histhead">Verlauf${cur.set_no > 1 ? ` · Set ${cur.set_no}` : ''} · Leg ${cur.leg_no}</div>
    <div class="h-histrow"><b>${name('a')}</b><div>${chips('a')}</div></div>
    <div class="h-histrow"><b>${name('b')}</b><div>${chips('b')}</div></div></div>`;
}

/* ---------- Bausteine ---------- */
const rmap = S => Object.fromEntries(S.rounds.map(r => [r.id, r]));
const bno = (S, id) => (S.boards.find(b => b.id === id) || {}).number;
const pausedT = (S, id) => { const e = S.entries.find(x => x.id === id); const t = e && e.paused_until ? Date.parse(e.paused_until) : 0; return t > Date.now() ? t : 0; };
const pauseLine = S => {
  const ps = S.entries.filter(e => pausedT(S, e.id)).filter(e => S.matches.some(m => m.status === 'ready' && (m.entry_a === e.id || m.entry_b === e.id)));
  const t = x => x > Date.parse('9000-01-01') ? '' : ` bis ${new Date(x).toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'})}`;
  return ps.length ? `<div class="h-pause">Pause: ${ps.map(e => `${esc(e.name)}${t(pausedT(S, e.id))}`).join(', ')}</div>` : '';
};
const isPaused = (S, m) => pausedT(S, m.entry_a) || pausedT(S, m.entry_b);
const waiting = S => { const r = rmap(S); return S.matches.filter(m => m.status === 'ready' && !isPaused(S, m)).sort((a, b) => (r[a.round_id]?.sched ?? 0) - (r[b.round_id]?.sched ?? 0) || a.position - b.position); };
const called = S => S.matches.filter(m => m.status === 'queued').sort((a, b) => (bno(S, a.board_id) || 0) - (bno(S, b.board_id) || 0));

/** Format kurz erklärt: „Best of 3 Sets · 1 Set = Best of 5 Legs“ bzw. „Best of 3 Legs“ */
function fmtShort(S, m) {
  const r = roundOf(S, m), sets = m.sets_to_win ?? r.sets_to_win ?? 0, legs = m.legs_to_win ?? r.legs_to_win ?? 2, bo = x => 2 * x - 1;
  return sets > 0 ? `Best of ${bo(sets)} Sets <i>·</i> 1 Set = Best of ${bo(legs)} Legs` : `Best of ${bo(legs)} Legs`;
}

/** Große Spielkarte mit Reststand */
function matchCard(S, m, big = false) {
  const {st, sets, last} = liveState(S, m);
  const row = s => {
    const on = !st.winner && st.toThrow === s, rest = st.rest[s];
    const hint = on && rest <= 170 ? checkout(rest, 3, S.t.out_mode) : null;
    const lv = !big && !st.winner && last(s);
    return `<div class="h-row ${on ? 'on' : ''} ${st.winner === s ? 'won' : ''}">
      <div class="h-name"><span>${esc(entryName(S, m['entry_' + s]))}</span>${hint ? `<small>${hint.join(' ')}</small>` : ''}${lv ? `<i class="h-lastv">zuletzt ${visitText(lv)}</i>` : ''}</div>
      ${sets ? `<div class="h-num">${st.sets[s]}</div>` : ''}<div class="h-num">${st.legs[s]}</div>
      <div class="h-rest">${st.winner ? '' : rest}</div></div>`;
  };
  return `<div class="h-card ${big ? 'big' : ''} ${sets ? 'sets' : ''}">
    <div class="h-cardhead"><b>Scheibe ${bno(S, m.board_id) || '–'}</b><span>${esc(roundOf(S, m).name || '')}</span>
      <span class="h-fmt">${fmtShort(S, m)}</span>
      ${st.winner ? '' : `<em class="h-setleg">${sets ? `Set ${st.setNo} · ` : ''}Leg ${sets ? st.legInSet : st.legNo}</em>`}</div>
    <div class="h-cols"><span></span>${sets ? '<span>Sets</span>' : ''}<span>Legs</span><span>Rest</span></div>
    ${row('a')}${row('b')}</div>`;
}

function callList(S, max) {
  const c = called(S), w = waiting(S).slice(0, Math.max(0, max - c.length));
  return `<div class="h-calls ${c.length > 4 ? 'many' : ''}">${c.map(m => `<div class="h-call"><b class="h-bno">${bno(S, m.board_id)}</b><span>${esc(entryName(S, m.entry_a))}</span><em>–</em><span>${esc(entryName(S, m.entry_b))}</span></div>`).join('')}
    ${w.length ? `<div class="h-sub">Gleich dran</div>${w.map(m => `<div class="h-next"><span>${esc(entryName(S, m.entry_a))}</span><em>–</em><span>${esc(entryName(S, m.entry_b))}</span></div>`).join('')}` : ''}
    ${!c.length && !w.length ? '<div class="h-empty">Keine wartenden Spiele</div>' : ''}${pauseLine(S)}</div>`;
}

/* ---------- Turnierbetrieb (geteilt) ---------- */
function auto(S) {
  if (!S.matches.length) return waitScreen(S, 'Gleich geht\'s los!');
  const live = S.matches.filter(m => m.status === 'live').sort((a, b) => (bno(S, a.board_id) || 0) - (bno(S, b.board_id) || 0));
  const pages = Math.ceil(live.length / 4);
  const active = new Set(S.matches.filter(m => ['ready', 'queued', 'live'].includes(m.status)).map(m => m.round_id));
  const brs = ['W', 'L', 'GF', 'P3'].filter(b => S.rounds.some(r => r.bracket === b && active.has(r.id)));
  const slides = [...Array.from({length: pages}, (_, i) => ({k: 'live', i})), ...(brs.length ? brs : ['W']).map(b => ({k: 'tree', b}))];
  const ranks = ranksCompact(S);
  if (ranks) slides.push({k: 'ranks'});
  const cur = slides[tick % slides.length];
  let left;
  if (cur.k === 'live') {
    const part = live.slice(cur.i * 4, cur.i * 4 + 4);
    left = `<h2 class="h-title">Laufende Spiele${pages > 1 ? ` <small>${cur.i + 1}/${pages}</small>` : ''}</h2>
      <div class="h-grid n${part.length} ${part.length > 2 ? 'compact' : ''}">${part.map(m => matchCard(S, m)).join('')}</div>`;
  } else if (cur.k === 'ranks') left = ranks;
  else left = treeNow(S, cur.b);
  return `<div class="h-split"><section class="h-left">${left}</section>
    <section class="h-right"><h2 class="h-title">An die Scheibe</h2>${callList(S, 5)}</section></div>`;
}

/** Aktuelle Runden eines Bereichs als gut lesbare Paarungsliste (statt kleinem Baum) */
const BR = {W: 'Winner-Bracket', L: 'Loser-Bracket', GF: 'Finale', P3: 'Spiel um Platz 3'};
const ACTIVE = ['ready', 'queued', 'live'];
function treeNow(S, br) {
  const inBr = S.rounds.filter(r => r.bracket === br).sort((a, b) => a.sort - b.sort);
  const isActive = r => S.matches.some(m => m.round_id === r.id && ACTIVE.includes(m.status));
  let first = inBr.findIndex(isActive);
  if (first < 0) first = Math.max(0, inBr.length - 1);
  const cnt = r => S.matches.filter(m => m.round_id === r.id && m.status !== 'bye').length;
  // erste aktive Runde, dazu die nächste, solange insgesamt höchstens 16 Paarungen
  const rs = [inBr[first]]; if (inBr[first + 1] && cnt(inBr[first]) + cnt(inBr[first + 1]) <= 16) rs.push(inBr[first + 1]);
  const ids = new Set(rs.map(r => r.id));
  const names = Object.fromEntries(S.entries.map(e => [e.id, e.name]));
  const boards = Object.fromEntries(S.boards.map(b => [b.id, b.number]));
  const view = viewFromDb(S.rounds, S.matches, names, boards).filter(v => S.matches.some(m => m.key === v.key && ids.has(m.round_id)));
  const isDouble = S.rounds.some(r => r.bracket === 'L');
  const side = (sl, done, k) => {
    const txt = sl.name ? esc(sl.name) : sl.bye ? 'Freilos' : esc(sl.hint || 'offen');
    return `<span class="rl-n ${k} ${sl.name ? '' : 'ph'} ${done ? (sl.win ? 'win' : 'lose') : ''}">${txt}</span>`;
  };
  const stat = v => v.status === 'live' ? `<span class="rl-st on"><em>Scheibe</em> ${v.board || '–'}</span>`
    : v.status === 'queued' ? `<span class="rl-st call" title="aufgerufen">→ <em>Scheibe</em> ${v.board || '–'}</span>`
    : v.status === 'ready' ? '<span class="rl-st">wartet</span>' : v.status === 'done' ? '<span class="rl-st done">✓</span>' : '<span class="rl-st"></span>';
  const row = v => {
    const done = v.status === 'done', sc = v.a.score != null && (done || v.status === 'live');
    return `<div class="rl-row st-${v.status}">${side(v.a, done, 'a')}<b class="rl-s sa">${sc ? v.a.score : ''}</b>
      <i class="rl-x">${sc ? ':' : '–'}</i><b class="rl-s sb">${sc ? v.b.score : ''}</b><span class="rl-lv">${v.status === 'live' ? '<i class="ldot"></i>LIVE' : ''}</span>${side(v.b, done, 'b')}${stat(v)}</div>`;
  };
  /** Set-Spiele: Spieler untereinander, Spalten Sets | Legs (im laufenden Set) – wie auf der Spielkarte */
  const rowSets = v => {
    const m = S.matches.find(x => x.key === v.key), done = v.status === 'done', live = v.status === 'live';
    let sa = '', sb = '', la = '', lb = '';
    if (live) { const {st} = liveState(S, m); [sa, sb, la, lb] = [st.sets.a, st.sets.b, st.legs.a, st.legs.b]; }
    else if (done) {
      [sa, sb] = [m.sets_a, m.sets_b];
      // vor einer Formatänderung ohne Sets gespielt → Legs zeigen
      if (!(m.sets_a || m.sets_b)) { [sa, sb, la, lb] = ['', '', m.legs_total_a, m.legs_total_b]; }
    }
    return `<div class="rl-row st-${v.status}">${side(v.a, done, 'a')}<b class="rl-s sa">${sa}</b><b class="rl-l la">${la}</b>
      ${side(v.b, done, 'b')}<b class="rl-s sb">${sb}</b><b class="rl-l lb">${lb}</b>
      <span class="rl-lv">${live ? '<i class="ldot"></i>LIVE' : ''}</span>${stat(v)}</div>`;
  };
  const inRound = r => view.filter(v => S.matches.find(m => m.key === v.key).round_id === r.id && v.status !== 'bye').sort((a, b) => a.position - b.position);
  // zweizeilige Paarungen: einspaltig passen etwa 6 aufs Bild, sonst alle Runden der Folie zweispaltig
  const total = rs.reduce((n, r) => n + inRound(r).length, 0), twoAll = total > 6;
  const sections = rs.map(r => {
    const vs = inRound(r);
    return `<div class="rl-sec"><h3>${esc(r.name)} <small>${esc(formatLabel({sets: r.sets_to_win, legs: r.legs_to_win}))}</small></h3>
      <div class="rl-list ${twoAll || vs.length > 4 ? 'two' : ''} ${r.sets_to_win > 0 ? 'sets' : ''}">${vs.map(r.sets_to_win > 0 ? rowSets : row).join('')}</div></div>`;
  }).join('');
  return `<h2 class="h-title">${isDouble ? BR[br] : 'Turnierbaum'} – aktuelle Runden</h2><div class="rl">${sections}</div>`;
}
function fit(box) {
  const inner = box.firstElementChild; if (!inner) return;
  inner.style.transform = '';
  const s = Math.min(box.clientWidth / inner.scrollWidth, box.clientHeight / inner.scrollHeight, 2.2);
  inner.style.transform = `scale(${s})`; inner.style.transformOrigin = 'top left';
}

/* ---------- Warteschlange ---------- */
function queue(S) {
  const c = called(S), w = waiting(S).slice(0, 6);
  return `<div class="h-split q"><section><h2 class="h-title">Jetzt an die Scheibe</h2>
      ${c.map(m => `<div class="h-call xl"><b class="h-bno">${bno(S, m.board_id)}</b><span>${esc(entryName(S, m.entry_a))}</span><em>–</em><span>${esc(entryName(S, m.entry_b))}</span></div>`).join('') || '<div class="h-empty">Gerade niemand aufgerufen</div>'}</section>
    <section><h2 class="h-title">Gleich dran</h2>
      ${w.map(m => `<div class="h-next xl"><span>${esc(entryName(S, m.entry_a))}</span><em>–</em><span>${esc(entryName(S, m.entry_b))}</span></div>`).join('') || '<div class="h-empty">–</div>'}${pauseLine(S)}</section></div>`;
}

/* ---------- Bühne / Finale ---------- */
function stageMatch(S, sc) {
  const m = sc.match && S.matches.find(x => x.id === sc.match);
  return m || S.matches.filter(x => x.status === 'live').pop() || S.matches.filter(x => x.status === 'queued').pop();
}

function stage(S, sc) {
  const m = stageMatch(S, sc);
  if (!m) return `<div class="h-big">Bühne<small>Kein Spiel ausgewählt</small></div>`;
  const r = roundOf(S, m), vs = (S.byMatch[m.id] || []);
  const stat = side => {
    const x = vs.filter(v => v.side === side), d = x.reduce((a, v) => a + v.darts, 0), p = x.reduce((a, v) => a + (v.bust ? 0 : v.score), 0);
    return {avg: d ? (p / d * 3).toFixed(1) : '–', n180: x.filter(v => !v.bust && v.score === 180).length,
      n140: x.filter(v => !v.bust && v.score >= 140 && v.score < 180).length, high: Math.max(0, ...x.map(v => v.bust ? 0 : v.score)),
      fin: Math.max(0, ...x.filter(v => v.checkout).map(v => v.score))};
  };
  const a = stat('a'), b = stat('b');
  const name = s => esc(entryName(S, m['entry_' + s]));
  const song = s => walkons(S, m['entry_' + s]).map(x => `<div class="h-song">♪ ${esc(x)}</div>`).join('');
  if (['queued', 'ready', 'pending'].includes(m.status)) {
    return `<div class="h-stage"><div class="h-round">${esc(r.name || '')} · ${esc(formatLabel({sets: r.sets_to_win, legs: r.legs_to_win}))}</div>
      <div class="h-walk"><div><b>${name('a')}</b>${song('a')}</div><em>gegen</em><div><b>${name('b')}</b>${song('b')}</div></div></div>`;
  }
  const winner = m.status === 'done' ? `<div class="h-winner">🏆 ${esc(entryName(S, m.winner))} gewinnt</div>` : '';
  const line = (label, x, y) => `<div class="h-cmp"><b>${x}</b><span>${label}</span><b>${y}</b></div>`;
  return `<div class="h-stage"><div class="h-round">${esc(r.name || '')}</div>${winner}
    ${m.status === 'live' ? matchCard(S, m, true) + legHistory(S, m) : `<div class="h-vs"><div class="h-vsn">${name('a')}</div><div></div><div class="h-vsn">${name('b')}</div></div>`}
    <div class="h-cmps">${line('Average', a.avg, b.avg)}${line('180er', a.n180, b.n180)}${m.status === 'live' ? '' : line('140+', a.n140, b.n140) + line('Höchste Aufnahme', a.high || '–', b.high || '–')}${line('Höchstes Finish', a.fin || '–', b.fin || '–')}</div></div>`;
}

/* ---------- Ranglisten ---------- */
function stats(S) {
  const R = rankings(S);
  const cards = [['average', R.average], ['highestFinish', R.highestFinish], ['n180', R.n180], ['highest', R.highest]].filter(([, c]) => c.items.length);
  if (!cards.length) return `<div class="h-big">Ranglisten<small>erscheinen, sobald gespielt wird</small></div>`;
  return `<div class="h-ranks">${cards.map(([k, c]) => `<section><h3>${esc(c.title)}</h3><ol>${c.items.slice(0, 5).map((x, i) =>
    `<li class="${i === 0 ? 'first' : ''}"><span>${esc(x.name)}</span><b>${c.fmt(x[k])}</b></li>`).join('')}</ol></section>`).join('')}</div>`;
}

/** Ranglisten kompakt für die Wechselfolie im Turnierbetrieb (6 Listen, je Top 4) */
function ranksCompact(S) {
  const R = rankings(S);
  const cards = [['average', R.average], ['highestFinish', R.highestFinish], ['n180', R.n180],
    ['highest', R.highest], ['bestMatchAverage', R.bestMatchAverage], ['bestLeg', R.bestLeg]].filter(([, c]) => c.items.length);
  if (!cards.length) return '';
  return `<h2 class="h-title">Ranglisten</h2><div class="h-ranks compact n${cards.length}">${cards.map(([k, c]) => `<section><h3>${esc(c.title)}</h3><ol>${c.items.slice(0, 4).map((x, i) =>
    `<li class="${i === 0 ? 'first' : ''}"><span>${esc(x.name)}</span><b>${c.fmt(x[k])}</b></li>`).join('')}</ol></section>`).join('')}</div>`;
}

/* ---------- Ansage ---------- */
function message(S, sc) { return `<div class="h-big msg">${esc(sc.text || '')}</div>`; }

/* ---------- Endstand ---------- */
function podium(S) {
  const st = standings(S);
  const p = n => st.filter(x => x.place === n).map(x => esc(x.name)).join(' / ');
  return `<div class="h-podium"><h2 class="h-title">Endstand</h2>
    <div class="pod"><div class="p2"><span>2</span><b>${p(2)}</b></div><div class="p1"><span>🏆</span><b>${p(1)}</b></div><div class="p3"><span>3</span><b>${p(3)}</b></div></div></div>`;
}

window.addEventListener('resize', () => { const t = document.getElementById('htree'); if (t) fit(t); });
start();
