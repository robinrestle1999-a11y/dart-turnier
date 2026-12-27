/* =========================================================================
   Hallen-Bildschirm (großer TV an der Wand): tv.html?t=<Turnier> bzw. ?id=<Turnier-ID>
   Was angezeigt wird, steuert die Turnierleitung (Turnier › Hallen-Bildschirm):
     auto     Turnierbetrieb – links die gewählten Ansichten im Wechsel (screen.flow: Reihenfolge, an/aus, Sekunden), rechts Aufrufe
     auto2    (alt) wie auto mit der Abfolge Scheibe für Scheibe → alle kompakt → Ranglisten
     queue    Warteschlange – wer an welche Scheibe muss, wer gleich dran ist
     stage    Bühne – ein Spiel groß mit direktem Vergleich (z. B. Finale)
     stats    Ranglisten
     message  Ansage (freier Text)
     wall, table, spot, band  alle Scheiben auf einen Blick (tv-walls.js)
   Optional: &mode=… erzwingt eine Ansicht am Gerät (ohne Fernsteuerung), &sec=15 gleiche Wechselzeit für alle Folien (zum Testen).
   Ausgelegt auf ca. 80" in 5–15 m Entfernung: wenig Inhalt, sehr große Schrift.
   ========================================================================= */
import {isConfigured, errText, api} from './db.js';
import {esc, appUrl, qrSvg} from './ui/common.js';
import {themeKeeper} from './ui/theme.js';
import {createLive, rankings, standings, entryName, roundOf, liveState, walkons, DEFAULT_RANKS} from './live-data.js';
import {checkout} from './engine/x01.js';
import {formatLabel} from './engine/bracket.js';
import {setupFullscreen} from './ui/fullscreen.js';
import {createDrawShow} from './tv-draw.js';
import {normFlow} from './ui/screen-flow.js';
import {wall, table, spot, band} from './tv-walls.js';
import {watchConnection} from './ui/connection.js';
setupFullscreen({hideIdle: 4000});

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
let TID = params.get('t');
const FORCE = params.get('mode');
const SEC_PARAM = params.get('sec') ? Math.max(3, +params.get('sec')) : null;   // nur zum Testen: alle Folien gleich lang
const SEC = SEC_PARAM || 15;
let curSlide = null;
const OWN = {wall, table, spot, band};
const FULL = new Set(['wall', 'table']);   // Folien im Turnierbetrieb, die die ganze Breite nutzen (mit eigenen Aufrufen)
const helpers = () => ({called, waiting, bno, qr, rankSel, legHistory});
let L, qr = '', tick = 0, lastMode = null, keepTheme = () => {}, slideSec = null, slideTimer = null;
const drawShow = createDrawShow();

async function start() {
  if (!isConfigured()) return msg('Nicht eingerichtet.');
  if (!TID && params.get('id')) { try { TID = await (await api()).publicTournamentId(params.get('id')); } catch { TID = null; } }
  if (!TID) return msg('Hallen-Bildschirm: Link aus der Turnierleitung öffnen (Turnier › Hallen-Bildschirm).');
  try { L = await createLive(TID, () => paint(false)); } catch (e) { return msg(errText(e)); }
  { const db = await api(); watchConnection({ping: () => db.ping(), onBack: () => L.reload(), variant: 'conn-tv'}); keepTheme = themeKeeper(() => db.getLogo(TID)); }
  // Kurzer Link mit der Turnier-ID → weniger, dafür größere Kästchen im QR-Code (aus der Entfernung besser scannbar)
  const code = L.S.t.code;
  try { qr = await qrSvg(appUrl('live.html', code ? {id: code} : {t: TID}), 4); } catch { qr = ''; }
  paint(true);
  setInterval(() => { const c = document.getElementById('clock'); if (c) c.textContent = clock(); }, 10000);
  document.addEventListener('keydown', e => { if (e.key === 'f') document.documentElement.requestFullscreen?.(); });
  app.addEventListener('dblclick', () => document.documentElement.requestFullscreen?.());
}

const msg = t => { app.innerHTML = `<div class="center"><h1 style="font-size:4vh">${esc(t)}</h1></div>`; };
const clock = () => new Date().toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'});
const screen = () => FORCE ? {mode: FORCE} : (L.S.t.screen || {mode: 'auto'});

function paint(rotate) {
  const S = L.S, sc = screen();
  slideSec = null; curSlide = null;
  keepTheme(S.t.theme);
  if (sc.mode !== lastMode) { tick = 0; if (lastMode === 'draw') drawShow.stop(); lastMode = sc.mode; }
  if (sc.mode === 'draw') {
    const head = `<header class="h-head"><div class="logo"></div><h1>${esc(S.t.name)}</h1><div class="spacer"></div><b id="clock">${clock()}</b></header>`;
    if (!S.matches.length) { app.innerHTML = `<div class="h">${head}<main class="h-main">${waitScreen(S, 'Auslosung')}</main></div>`; return; }
    drawShow.update(app, S, sc, head, qr ? `<aside class="h-qr">${qr}<span>Live am Handy</span></aside>` : '');
    if (rotate || !slideTimer) next();
    return;
  }
  let body, fade = rotate;
  const own = OWN[sc.mode];
  // Vor „Turnier starten“ keine Paarungen zeigen (nur die Auslosungs-Show deckt sie auf); Ansage bleibt möglich
  const pre = !['running', 'finished'].includes(S.t.status);
  if (pre && sc.mode !== 'message') body = waitScreen(S, 'Gleich geht\'s los!');
  else if (S.t.status === 'finished' && (sc.mode === 'auto' || sc.mode === 'auto2' || own)) body = podium(S);
  else if (own) {
    if (!S.matches.length) { body = waitScreen(S, 'Gleich geht\'s los!'); }
    else {
      body = own(S, helpers(), tick);
      if (sc.mode === 'spot') slideSec = Math.max(5, +sc.spotSec || 12);
      else if (sc.mode === 'table') { slideSec = Math.max(5, +sc.rankSec || 10); fade = false; }
      else fade = false;            // Wand/Tafel/Laufband bleiben ruhig stehen
    }
  } else {
    body = ({queue, stage, stats, message}[sc.mode] || auto)(S, sc);
  }
  app.innerHTML = `<div class="h ${fade ? 'fade' : ''} ${own ? 'h-own m-' + sc.mode : ''} ${curSlide ? 'h-own m-' + curSlide : ''}">
    <header class="h-head"><div class="logo"></div><h1>${esc(S.t.name)}</h1><div class="spacer"></div><b id="clock">${clock()}</b></header>
    <main class="h-main">${body}</main>
    ${qr && sc.mode !== 'stage' && S.matches.length && !(pre && sc.mode !== 'message') ? `<aside class="h-qr">${qr}<span>Live am Handy</span></aside>` : ''}
  </div>`;
  const tree = document.getElementById('htree'); if (tree) fit(tree);
  watchVisits(S, sc);
  if (rotate || !slideTimer) next();
}
/** Nächste Folie: Dauer je Ansicht aus der Abfolge (Turnierbetrieb), sonst Standard */
function next() {
  clearTimeout(slideTimer);
  slideTimer = setTimeout(() => { tick++; paint(true); }, (SEC_PARAM || slideSec || SEC) * 1000);
}

/* ---------- Warten auf den Turnierbaum ---------- */
function waitScreen(S, title) {
  const act = S.entries.filter(e => !e.withdrawn), ci = act.filter(e => e.checked_in).length;
  const info = act.length ? `${act.length} Startplätze angemeldet${ci ? ` · ${ci} eingecheckt` : ''}` : 'Noch keine Startplätze angemeldet';
  return `<div class="h-wait">
    <div class="h-big">${esc(title)}<small>${S.matches.length ? 'Die Auslosung wird gleich gezeigt.' : S.t.status === 'draft' || S.t.status === 'checkin' ? 'Check-in läuft – die Auslosung folgt.' : 'Die Auslosung folgt in Kürze.'}</small></div>
    ${qr ? `<div class="h-wait-qr">${qr}<span>Live am Handy verfolgen</span></div>` : ''}
    <p class="h-wait-info">${esc(info)} · ${S.matches.length ? 'Turnierbaum steht' : 'noch kein Turnierbaum'}</p>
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
  if (!fresh.length || S.t.status === 'finished' && (sc.mode === 'auto' || sc.mode === 'auto2')) return;
  const sm = sc.mode === 'stage' ? stageMatch(S, sc) : null;
  const latest = arr => arr.sort((a, b) => a.seq_no - b.seq_no).pop();
  const own = sm && latest(fresh.filter(v => v.match_id === sm.id));
  if (own) return popup(S, sm, own, true);
  if (sc.mode === 'message' || OWN[sc.mode]) return;   // Wand & Co.: „180!“ an der Kachel bzw. im Laufband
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

/* ---------- Turnierbetrieb: Abfolge und Dauer je Ansicht in der Turnierleitung einstellbar ---------- */
function auto(S, sc) {
  if (!S.matches.length) return waitScreen(S, 'Gleich geht\'s los!');
  const byBoard = (a, b) => (bno(S, a.board_id) || 0) - (bno(S, b.board_id) || 0);
  const live = S.matches.filter(m => m.status === 'live').sort(byBoard);
  // je Scheibe ein Spiel: das laufende, sonst das aufgerufene
  const per = new Map();
  for (const m of S.matches.filter(x => x.board_id && ['live', 'queued'].includes(x.status))) {
    const o = per.get(m.board_id);
    if (!o || (o.status !== 'live' && m.status === 'live')) per.set(m.board_id, m);
  }
  const boards = [...per.values()].sort(byBoard);
  const ranks = ranksCompact(S), res = lastResults(S);
  const pages = Math.ceil(live.length / 4);
  const slides = [];
  for (const f of normFlow(sc).filter(x => x.on)) {
    if (f.k === 'live') for (let i = 0; i < pages; i++) slides.push({k: 'live', i, sec: f.sec});
    if (f.k === 'boards') boards.forEach((m, i) => slides.push({k: 'board', m, i, sec: f.sec}));
    if (f.k === 'all' && live.length) slides.push({k: 'all', sec: f.sec});
    if (f.k === 'ranks' && ranks) slides.push({k: 'ranks', sec: f.sec});
    if (f.k === 'results' && res) slides.push({k: 'results', sec: f.sec});
    if ((f.k === 'wall' || f.k === 'table') && S.boards.some(b => b.active)) slides.push({k: f.k, sec: f.sec});
  }
  // Spiel-Ansichten gewählt, aber gerade läuft nichts: stattdessen kurz „Gerade läuft kein Spiel“
  const gameOn = normFlow(sc).find(x => x.on && ['live', 'boards', 'all'].includes(x.k));
  if (gameOn && !slides.some(x => ['live', 'board', 'all'].includes(x.k))) slides.unshift({k: 'none', sec: gameOn.sec});
  let left;
  if (!slides.length) left = noLive(S);
  else {
    const cur = slides[tick % slides.length];
    slideSec = cur.sec;
    if (FULL.has(cur.k)) { curSlide = cur.k; return OWN[cur.k](S, helpers(), tick); }
    if (cur.k === 'none') left = noLive(S);
    else if (cur.k === 'ranks') left = ranks;
    else if (cur.k === 'results') left = `<h2 class="h-title">Zuletzt beendet</h2>${res}`;
    else if (cur.k === 'all') left = allCompact(S, live);
    else if (cur.k === 'board') left = boardSlide(S, cur.m, cur.i, boards.length);
    else {
      // Kachelgröße richtet sich nach der vollsten Seite – auf der letzten Seite mit nur 1 Spiel bleibt sie gleich groß
      const part = live.slice(cur.i * 4, cur.i * 4 + 4), n = Math.min(4, live.length);
      left = `<h2 class="h-title">Laufende Spiele${pages > 1 ? ` <small>${cur.i + 1}/${pages}</small>` : ''}</h2>
        <div class="h-grid n${n} ${n > 2 ? 'compact' : ''}">${part.map(m => matchCard(S, m)).join('')}</div>`;
    }
  }
  return `<div class="h-split"><section class="h-left">${left}</section>
    <section class="h-right"><h2 class="h-title">An die Scheibe</h2>${callList(S, 5)}</section></div>`;
}

/** Eine Scheibe groß: Spielstand mit Rest, Verlauf des Legs, direkter Vergleich – bzw. der Aufruf */
function boardSlide(S, m, i, n) {
  const title = `<h2 class="h-title">Scheibe ${bno(S, m.board_id) || '–'} <small>${i + 1}/${n}</small></h2>`;
  if (m.status !== 'live') {
    const r = roundOf(S, m);
    return `${title}<div class="h-callbig"><div class="h-cbtag">Aufgerufen</div>
      <div class="h-cbnames"><b>${esc(entryName(S, m.entry_a))}</b><em>gegen</em><b>${esc(entryName(S, m.entry_b))}</b></div>
      <div class="h-cbinfo">${esc(r.name || '')} · ${fmtShort(S, m)}</div>
      <div class="h-cbgo">Bitte an Scheibe ${bno(S, m.board_id) || '–'}</div></div>`;
  }
  const vs = S.byMatch[m.id] || [];
  const stat = side => {
    const x = vs.filter(v => v.side === side), d = x.reduce((a, v) => a + (v.darts || 3), 0), p = x.reduce((a, v) => a + (v.bust ? 0 : v.score), 0);
    const sc = v => (v.bust ? 0 : v.score);
    return {avg: d ? (p / d * 3).toFixed(1) : '–', n180: x.filter(v => sc(v) === 180).length,
      n140: x.filter(v => sc(v) >= 140).length, n100: x.filter(v => sc(v) >= 100).length};
  };
  const a = stat('a'), b = stat('b');
  const line = (label, x, y) => `<div class="h-cmp"><b>${x}</b><span>${label}</span><b>${y}</b></div>`;
  return `${title}${matchCard(S, m, true)}${legHistory(S, m)}
    <div class="h-cmps">${line('Average', a.avg, b.avg)}${line('180er', a.n180, b.n180)}${line('140+', a.n140, b.n140)}${line('100+', a.n100, b.n100)}</div>`;
}

/** Alle laufenden Spiele kompakt: nur Legs bzw. Sets, ohne Restpunkte */
function allCompact(S, live) {
  const row = m => {
    const {st, sets} = liveState(S, m);
    const on = s => (!st.winner && st.toThrow === s ? 'on' : '');
    const val = s => (sets ? `${st.sets[s]}<small>${st.legs[s]}</small>` : st.legs[s]);
    return `<div class="h-cr"><b class="h-bno">${bno(S, m.board_id) || '–'}</b>
      <span class="h-crn a ${on('a')}">${esc(entryName(S, m.entry_a))}</span><b class="h-crs">${val('a')}</b><i>:</i><b class="h-crs">${val('b')}</b>
      <span class="h-crn b ${on('b')}">${esc(entryName(S, m.entry_b))}</span><b class="h-bno h-crb">${bno(S, m.board_id) || '–'}</b></div>`;
  };
  const anySets = live.some(m => liveState(S, m).sets);
  return `<h2 class="h-title">Alle laufenden Spiele <small>${anySets ? 'Sets (klein: Legs im Set)' : 'Legs'}</small></h2>
    <div class="h-comp ${live.length > 6 ? 'many' : ''}">${live.map(row).join('')}</div>`;
}

/** Die zuletzt beendeten Spiele (bis zu 6) – leer, wenn noch keins beendet ist */
function lastResults(S) {
  const done = S.matches.filter(m => m.status === 'done' && m.result_source !== 'bye' && m.entry_a && m.entry_b)
    .sort((a, b) => String(b.finished_at || '').localeCompare(String(a.finished_at || ''))).slice(0, 6);
  if (!done.length) return '';
  const res = m => {
    const sets = (m.sets_a || m.sets_b) > 0, x = sets ? [m.sets_a, m.sets_b] : [m.legs_total_a ?? m.legs_a, m.legs_total_b ?? m.legs_b];
    const w = s => (m.winner && m.winner === m['entry_' + s] ? 'win' : 'lose');
    return `<div class="h-res"><span class="h-rn a ${w('a')}">${esc(entryName(S, m.entry_a))}</span><b class="h-rs">${m.result_source === 'walkover' ? '' : x[0]}</b><i>${m.result_source === 'walkover' ? 'kampflos' : ':'}</i><b class="h-rs">${m.result_source === 'walkover' ? '' : x[1]}</b><span class="h-rn b ${w('b')}">${esc(entryName(S, m.entry_b))}</span><small>${esc(roundOf(S, m).name || '')}</small></div>`;
  };
  return `<div class="h-results">${done.map(res).join('')}</div>`;
}

/** Gerade läuft nichts: kurzer Hinweis + die zuletzt beendeten Spiele */
function noLive(S) {
  const fin = S.t.status === 'finished', res = lastResults(S);
  return `<h2 class="h-title">${fin ? 'Turnier beendet' : 'Gerade läuft kein Spiel'}</h2>
    ${fin ? '' : '<p class="h-note">Gleich geht\'s weiter – die nächsten Aufrufe stehen rechts.</p>'}
    ${res ? `<h3 class="h-sub">Zuletzt beendet</h3>${res}` : ''}`;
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
      n140: x.filter(v => !v.bust && v.score >= 140).length, n100: x.filter(v => !v.bust && v.score >= 100).length,
      high: Math.max(0, ...x.map(v => v.bust ? 0 : v.score))};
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
    <div class="h-cmps">${line('Average', a.avg, b.avg)}${line('180er', a.n180, b.n180)}${line('140+', a.n140, b.n140)}${line('100+', a.n100, b.n100)}${m.status === 'live' ? '' : line('Höchste Aufnahme', a.high || '–', b.high || '–')}</div></div>`;
}

/* ---------- Ranglisten ---------- */
function stats(S) {
  const R = rankings(S);
  const cards = rankSel(S).map(k => [k, R[k]]).filter(([, c]) => c && c.items.length);
  if (!cards.length) return `<div class="h-big">Ranglisten<small>erscheinen, sobald gespielt wird</small></div>`;
  return `<div class="h-ranks n${cards.length}">${cards.map(([k, c]) => `<section><h3>${esc(c.title)}</h3><ol>${c.items.slice(0, 5).map((x, i) =>
    `<li class="${i === 0 ? 'first' : ''}"><span>${esc(x.name)}</span><b>${c.fmt(x[k])}</b></li>`).join('')}</ol></section>`).join('')}</div>`;
}

/** Welche Ranglisten der Bildschirm zeigt – Auswahl in der Turnierleitung (Hallen-Bildschirm) */
const rankSel = S => { const r = (S.t.screen || {}).ranks; return Array.isArray(r) && r.length ? r : DEFAULT_RANKS; };

/** Ranglisten kompakt für die Wechselfolie im Turnierbetrieb (ausgewählte Listen, je Top 4–5) */
function ranksCompact(S) {
  const R = rankings(S);
  const cards = rankSel(S).map(k => [k, R[k]]).filter(([, c]) => c && c.items.length);
  if (!cards.length) return '';
  const n = cards.length <= 2 ? 6 : 4;
  return `<h2 class="h-title">Ranglisten</h2><div class="h-ranks compact n${cards.length}">${cards.map(([k, c]) => `<section><h3>${esc(c.title)}</h3><ol>${c.items.slice(0, n).map((x, i) =>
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
