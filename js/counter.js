/* =========================================================================
   Counter – Score-Erfassung an einer Scheibe (Zugang über QR-Code, ohne Login)

   Offline-Absicherung („Postausgang“):
   * Jede Eingabe wird zuerst lokal gespeichert (localStorage) und in eine
     Warteschlange gelegt. Der Spielstand wird immer aus den lokalen Aufnahmen
     berechnet – das Spiel läuft auch ohne Netz weiter.
   * Die Warteschlange wird der Reihe nach an den Server geschickt; bei
     Verbindungsfehlern wird automatisch wiederholt. Jede Aufnahme hat eine
     eindeutige ID, doppelt gesendete erkennt der Server.
   * Nach Neuladen oder Absturz wird der Stand aus dem lokalen Speicher geholt.
   ========================================================================= */
import {isConfigured, api, errText} from './db.js';
import {esc} from './ui/common.js';
import {matchState, applyVisit, minDartsToFinish, checkout} from './engine/x01.js';
import {formatLabel} from './engine/bracket.js';
import {setupFullscreen} from './ui/fullscreen.js';
import {setupHelp} from './ui/help.js';
import {themeKeeper} from './ui/theme.js';
setupHelp({context: () => 'counter', position: 'top'});
setupFullscreen({position: 'top'});

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
const TOKEN = params.get('k') || localStorage.getItem('dart-counter:last') || '';
const KEY = 'dart-counter:' + TOKEN;
const DEVICE = localStorage.getItem('dart-counter:device') || (() => { const d = crypto.randomUUID(); localStorage.setItem('dart-counter:device', d); return d; })();

let db;
let server = null;           // letzte Antwort von counter_state
let L = null;                // lokaler Zustand: {matchId, first, visits:[], ops:[], finished}
let input = '';
let sync = {state: 'ok', since: null, error: null};
let others = [];             // andere Geräte an dieser Scheibe
let dialog = null;           // offener Dialog (Checkout-Darts, Spielende …)
// Eingabeart: 'visit' = Summe der Aufnahme, 'dart' = jeden Dart einzeln (nur Rechenhilfe, gesendet wird die Summe)
let mode = localStorage.getItem('dart-counter:mode') === 'dart' ? 'dart' : 'visit';
let mult = 1;                // Dart-Modus: 1 Single, 2 Double, 3 Triple für den nächsten Dart
const setMode = m => { mode = m; localStorage.setItem('dart-counter:mode', m); if (L) { L.mode = m; L.pending = []; save(); } mult = 1; };

/* ---------------- Lokaler Speicher ---------------- */
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(L)); } catch { /* voll/privat – Spiel läuft trotzdem */ } };
const loadLocal = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };

/* ---------------- Start ---------------- */
async function start() {
  if (!TOKEN) return fatal('Kein Zugangscode', 'Bitte den QR-Code an der Scheibe scannen.');
  if (!isConfigured()) return fatal('Nicht eingerichtet', 'Die App ist noch nicht mit der Datenbank verbunden.');
  if (params.get('k')) { localStorage.setItem('dart-counter:last', TOKEN); history.replaceState(null, '', location.pathname + '?k=' + TOKEN); }
  db = await api();
  keepTheme = themeKeeper(() => db.rpc('counter_logo', {p_token: TOKEN}));
  L = loadLocal();
  // letzter bekannter Serverstand – damit nach Neuladen auch ohne Netz weitergezählt werden kann
  try { server = JSON.parse(localStorage.getItem(KEY + ':srv') || 'null'); } catch { server = null; }
  await refresh(true);
  setInterval(() => { if (!pendingOps()) refresh(false); }, 5000);
  setInterval(flush, 3000);
  window.addEventListener('online', flush);
  wakeLock();
}

let keepTheme = () => {};

function fatal(title, text) {
  app.innerHTML = `<div class="center"><div class="card stack" style="max-width:460px;text-align:center"><div class="logo" style="margin:0 auto"></div>
    <h2>${esc(title)}</h2><p class="mut">${esc(text)}</p></div></div>`;
}

const pendingOps = () => (L && L.ops.length) || 0;

/** Serverstand holen. Lokaler Stand mit offenen Eingaben hat Vorrang. */
async function refresh(first) {
  try {
    server = await db.rpc('counter_state', {p_token: TOKEN});
    try { localStorage.setItem(KEY + ':srv', JSON.stringify(server)); } catch { /* egal */ }
    setSync(pendingOps() ? 'pending' : 'ok');
  } catch (e) {
    const msg = errText(e);
    if (/QR-Code|deaktiviert/i.test(msg)) { localStorage.removeItem('dart-counter:last'); return fatal('Zugang ungültig', msg); }
    setSync('offline', msg);
    if (first && (!L || !server)) {
      fatal('Keine Verbindung', 'Der Server ist nicht erreichbar. Bitte WLAN prüfen – es wird automatisch erneut versucht.');
      setTimeout(() => refresh(true), 4000);
      return;
    }
    if (first) render();
    return;
  }
  if (first && !presenceStarted && server.board) startPresence();
  const m = server.match;
  if (!L || !m || L.matchId !== m.id) {
    if (L && pendingOps()) { render(); return; }               // lokale Eingaben erst loswerden
    L = m ? {matchId: m.id, first: m.first_starter, visits: (m.visits || []).map(v => ({...v, synced: true})), ops: [], finished: false, pending: []} : null;
    save();
  } else if (!pendingOps()) {
    // gleicher Spielstand → Server übernehmen (z. B. nach Korrektur auf anderem Gerät)
    L.first = m.first_starter || L.first;
    if ((m.visits || []).length !== L.visits.length) L.visits = m.visits.map(v => ({...v, synced: true}));
    save();
  }
  render();
}

/* ---------------- Postausgang ---------------- */
let flushing = false;
async function flush() {
  if (flushing || !L || !L.ops.length) return;
  flushing = true;
  try {
    while (L.ops.length) {
      const op = L.ops[0];
      if (op.type === 'start') await db.rpc('counter_start', {p_token: TOKEN, p_match: L.matchId, p_first: op.first});
      else if (op.type === 'visit') {
        await db.rpc('counter_visit', {p_token: TOKEN, p_visit: {...op.visit, match_id: L.matchId}});
        const v = L.visits.find(x => x.id === op.visit.id); if (v) v.synced = true;
      } else if (op.type === 'undo') await db.rpc('counter_undo', {p_token: TOKEN, p_match: L.matchId, p_visit: op.id});
      else if (op.type === 'finish') await db.rpc('counter_finish', {p_token: TOKEN, p_match: L.matchId});
      L.ops.shift(); save();
    }
    setSync('ok');
    if (L.finished) { L = null; save(); input = ''; await refresh(false); }
  } catch (e) {
    const msg = errText(e);
    if (/Verbindung|fetch|network|timeout|Load failed/i.test(msg)) setSync('offline', msg);
    else setSync('error', msg);
  } finally { flushing = false; render(); }
}

function queue(op) { L.ops.push(op); save(); setSync('pending'); flush(); }

function setSync(state, error = null) {
  if (state === 'offline' && sync.state !== 'offline') sync.since = Date.now();
  if (state !== 'offline') sync.since = null;
  sync.state = state; sync.error = error;
  paintSync();
}

/** Bei unlösbarem Konflikt: lokalen Stand verwerfen, Server übernehmen */
async function resetToServer() {
  L = null; save(); setSync('ok'); await refresh(false);
}

/* ---------------- Spiel-Logik ---------------- */
function current() {
  const m = server && server.match;
  if (!m || !L || L.matchId !== m.id) return null;
  const t = server.tournament;
  const st = matchState({format: {sets: m.sets_to_win || 0, legs: m.legs_to_win}, startScore: t.start_score, out: t.out_mode,
    firstStarter: L.first || 'a', visits: L.visits});
  return {m, t, st};
}

/* ---------- Erfassung je Dart ---------- */
const dartLabel = d => d.v === 0 ? '0' : d.v === 50 ? 'Bull' : d.v === 25 ? '25' : (d.m === 3 ? 'T' : d.m === 2 ? 'D' : '') + d.n;
const pending = () => (L && L.pending) || [];
const pendingSum = () => pending().reduce((a, d) => a + d.v, 0);
const finishes = (d, out) => out === 'single' ? d.v > 0 : out === 'master' ? d.m >= 2 : d.m === 2;

function addDart(n) {
  const c = current(); if (!c || c.st.winner || dialog) return;
  const out = c.t.out_mode, side = c.st.toThrow, rest = c.st.rest[side];
  let d;
  if (n === 0) d = {n: 0, m: 1, v: 0};
  else if (n === 25) d = mult >= 2 ? {n: 25, m: 2, v: 50} : {n: 25, m: 1, v: 25};   // Double + 25 = Bull
  else d = {n, m: mult, v: n * mult};
  if (n === 25 && mult === 3) { flashError('Ein Triple-Bull gibt es nicht.'); mult = 1; render(); return; }
  mult = 1;
  L.pending = [...pending(), d]; save();
  const sum = pendingSum(), left = rest - sum, minRest = out === 'single' ? 0 : 2;
  if (left === 0 && finishes(d, out)) return commitDarts(c, {checkout: true});
  if (left < 0 || left < minRest) return commitDarts(c, {bust: true});
  if (pending().length === 3) return commitDarts(c, {});
  render();
}

function commitDarts(c, {checkout = false, bust = false}) {
  const side = c.st.toThrow, rest = c.st.rest[side], ds = pending();
  // Darts aufs Doppel: Würfe, bei denen der Rest mit einem Dart auscheckbar war
  let r = rest, onDouble = 0;
  for (const d of ds) { if (checkoutOne(r, c.t.out_mode)) onDouble++; r -= d.v; }
  const v = {id: crypto.randomUUID(), seq_no: L.visits.length ? Math.max(...L.visits.map(x => x.seq_no)) + 1 : 1, side,
    score: ds.reduce((a, d) => a + d.v, 0), set_no: c.st.setNo, leg_no: c.st.legNo, visit_no: c.st.visitNo[side] + 1,
    darts: checkout ? ds.length : 3, bust, checkout, darts_on_double: c.t.ask_double_darts ? onDouble : null};
  L.pending = []; save();
  if (bust) toastMsg(`Bust! (${ds.map(dartLabel).join(' · ')})`);
  addVisit(v);
}
const checkoutOne = (r, out) => !!checkout(r, 1, out);

function dartBack() {
  if (pending().length) { L.pending = pending().slice(0, -1); save(); render(); }
  else undo();
}

function toastMsg(msg) {
  const t = document.getElementById('toast'); if (!t) return;
  t.textContent = msg; t.classList.add('on'); clearTimeout(toastMsg.t); toastMsg.t = setTimeout(() => t.classList.remove('on'), 2200);
}

function submitScore(score) {
  const c = current(); if (!c || c.st.winner || dialog) return;
  const side = c.st.toThrow, rest = c.st.rest[side];
  const r = applyVisit(rest, score, c.t.out_mode);
  if (r.invalid) { flashError(r.invalid); return; }
  const base = {id: crypto.randomUUID(), seq_no: L.visits.length ? Math.max(...L.visits.map(v => v.seq_no)) + 1 : 1, side, score,
    set_no: c.st.setNo, leg_no: c.st.legNo, visit_no: c.st.visitNo[side] + 1, darts: 3, bust: r.bust, checkout: r.checkout};
  input = '';
  if (r.checkout) return askCheckout(base, rest, c);
  addVisit(base);
}

function addVisit(v) {
  L.visits.push({...v, synced: false});
  queue({type: 'visit', visit: v});
  const c = current();
  if (c && c.st.winner) dialog = {type: 'end'};
  render();
}

function askCheckout(base, rest, c) {
  const min = minDartsToFinish(rest, c.t.out_mode) || 1;
  dialog = {type: 'checkout', base, min, askDouble: c.t.ask_double_darts};
  render();
}

function undo() {
  if (!L || !L.visits.length) return;
  const last = L.visits.pop();
  const qi = L.ops.findIndex(o => o.type === 'visit' && o.visit.id === last.id);
  if (qi >= 0 && !(flushing && qi === 0)) L.ops.splice(qi, 1);   // noch nicht gesendet → einfach streichen
  else L.ops.push({type: 'undo', id: last.id});
  L.pending = [];
  dialog = null; save(); setSync(L.ops.length ? 'pending' : 'ok'); flush(); render();
}

function startMatch(first) {
  L.first = first; save();
  queue({type: 'start', first});
  render();
}

function finishMatch() {
  try { const m = server.match; localStorage.setItem(KEY + ':last', JSON.stringify({a: sideName(m, 'a'), b: sideName(m, 'b'), res: resultText(m, current().st), stats: matchStats(L.visits), at: Date.now()})); } catch { /* egal */ }
  L.finished = true; dialog = null;
  queue({type: 'finish'});
  render();
}

/* ---------------- Darstellung ---------------- */
const sideName = (m, s) => (m[s] && m[s].name) || '?';
const resultText = (m, st) => (m.sets_to_win ? `${st.sets.a}:${st.sets.b} Sets` : `${st.legs.a}:${st.legs.b} Legs`);

/** Spielstatistik beider Seiten aus den Aufnahmen */
export function matchStats(visits) {
  const out = {};
  for (const side of ['a', 'b']) {
    const vs = visits.filter(v => v.side === side), pts = v => (v.bust ? 0 : v.score);
    const darts = vs.reduce((a, v) => a + (v.darts || 3), 0), sum = vs.reduce((a, v) => a + pts(v), 0);
    const co = vs.filter(v => v.checkout && !v.bust).map(pts);
    out[side] = {avg: darts ? (sum / darts * 3).toFixed(1) : '–', darts, high: Math.max(0, ...vs.map(pts)),
      n180: vs.filter(v => pts(v) === 180).length, n140: vs.filter(v => pts(v) >= 140 && pts(v) < 180).length,
      n100: vs.filter(v => pts(v) >= 100 && pts(v) < 140).length, finish: co.length ? Math.max(...co) : 0};
  }
  return out;
}
function statsTable(st, names) {
  const rows = [['Ø 3 Darts', 'avg'], ['Höchste Aufnahme', 'high'], ['180er', 'n180'], ['140+', 'n140'], ['100+', 'n100'], ['Höchstes Finish', 'finish'], ['Darts', 'darts']];
  const cell = (k, s) => { const v = st[s][k]; return v === 0 && k !== 'darts' ? '–' : v; };
  const best = k => { const a = parseFloat(st.a[k]) || 0, b = parseFloat(st.b[k]) || 0; return k === 'darts' ? '' : a > b ? 'a' : b > a ? 'b' : ''; };
  return `<table class="c-mstats"><thead><tr><th>${esc(names[0])}</th><th></th><th>${esc(names[1])}</th></tr></thead><tbody>
    ${rows.map(([l, k]) => `<tr><td class="${best(k) === 'a' ? 'top' : ''}">${cell(k, 'a')}</td><th>${l}</th><td class="${best(k) === 'b' ? 'top' : ''}">${cell(k, 'b')}</td></tr>`).join('')}
  </tbody></table>`;
}
function lastMatchHtml() {
  let x = null; try { x = JSON.parse(localStorage.getItem(KEY + ':last') || 'null'); } catch { x = null; }
  if (!x || Date.now() - x.at > 2 * 3600e3) return '';
  return `<details class="c-last card"><summary>Letztes Spiel: <b>${esc(x.a)}</b> ${esc(x.res)} <b>${esc(x.b)}</b></summary>${statsTable(x.stats, [x.a, x.b])}</details>`;
}
function avg(visits, side) {
  const vs = visits.filter(v => v.side === side);
  const d = vs.reduce((a, v) => a + v.darts, 0), p = vs.reduce((a, v) => a + (v.bust ? 0 : v.score), 0);
  return d ? (p / d * 3).toFixed(1) : '–';
}

function render() {
  if (!server) return;
  const b = server.board, t = server.tournament, m = server.match;
  keepTheme(t.theme);
  const head = `<header class="c-head"><div class="logo sm"></div><b>Scheibe ${b.number}</b>${b.name ? `<span class="mut">${esc(b.name)}</span>` : ''}
    <div class="spacer"></div><span id="sync"></span></header>
    ${others.length ? `<div class="c-warn">⚠ Diese Scheibe ist noch auf einem anderen Gerät geöffnet. Bitte nur auf <b>einem</b> Gerät zählen.</div>` : ''}`;

  if (L && L.finished) {
    app.innerHTML = head + `<div class="center c-wait"><div class="stack" style="text-align:center"><h2>Ergebnis wird gesendet …</h2>
      <p class="mut">Bitte das Gerät nicht schließen, bis die Bestätigung kommt.</p></div></div>`;
    return paintSync();
  }
  if (!m || !L) {
    app.innerHTML = head + `<div class="center c-wait"><div class="stack" style="text-align:center">
      <h2>${t.status === 'finished' ? 'Turnier beendet' : 'Warte auf das nächste Spiel'}</h2>
      <p class="mut">${t.status === 'finished' ? 'Danke fürs Zählen!' : t.status === 'running' ? 'Sobald die Turnierleitung ein Spiel an diese Scheibe gibt, erscheint es hier automatisch.' : 'Das Turnier hat noch nicht begonnen.'}</p>
      <p class="small mut">${esc(t.name)}</p>${lastMatchHtml()}</div></div>`;
    return paintSync();
  }
  const fmt = formatLabel({sets: m.sets_to_win || 0, legs: m.legs_to_win});
  if (m.status === 'queued' && !L.first) {
    app.innerHTML = head + `<div class="center c-wait"><div class="card stack" style="max-width:560px;width:100%;text-align:center">
      <span class="mut small">${esc(m.round)} · ${esc(fmt)}</span>
      <h1 class="c-vs">${esc(sideName(m, 'a'))}<span>gegen</span>${esc(sideName(m, 'b'))}</h1>
      <p class="small mut" style="margin-bottom:-4px">Eingabe</p>
      <nav class="seg c-mode"><button class="${mode === 'visit' ? 'on' : ''}" data-mode="visit">Punkte je Aufnahme</button><button class="${mode === 'dart' ? 'on' : ''}" data-mode="dart">Jeder Dart einzeln</button></nav>
      <p>Wer wirft an? <span class="mut small">(z. B. nach Ausbullen)</span></p>
      <div class="c-choose"><button class="btn primary big" data-first="a">${esc(sideName(m, 'a'))}</button>
        <button class="btn primary big" data-first="b">${esc(sideName(m, 'b'))}</button></div>
      <p class="small mut">${t.start_score} · ${t.out_mode === 'double' ? 'Double-Out' : t.out_mode === 'master' ? 'Master-Out' : 'Single-Out'}</p>
    </div></div>`;
    app.querySelectorAll('[data-first]').forEach(x => x.onclick = () => startMatch(x.dataset.first));
    app.querySelectorAll('[data-mode]').forEach(x => x.onclick = () => { setMode(x.dataset.mode); render(); });
    return paintSync();
  }

  const c = current(), st = c.st;
  if (st.winner && !dialog) dialog = {type: 'end'};
  const side = s => {
    const on = !st.winner && st.toThrow === s;
    const inVisit = on && mode === 'dart' ? pending() : [];
    const rest = st.rest[s] - inVisit.reduce((a, d) => a + d.v, 0), left = 3 - inVisit.length;
    const hint = on && rest <= 170 ? checkout(rest, left, t.out_mode) : null;
    const last = [...L.visits].reverse().find(v => v.side === s && v.set_no === st.setNo && v.leg_no === st.legNo);
    return `<div class="c-side ${on ? 'on' : ''}">
      <div class="c-name">${st.starter === s ? '<i class="c-dot" title="Anwurf in diesem Leg"></i>' : ''}${esc(sideName(m, s))}</div>
      <div class="c-rest">${rest}</div>
      <div class="c-hint">${hint ? hint.join(' · ') : '&nbsp;'}</div>
      <div class="c-stats"><span>${m.sets_to_win ? `Sets <b>${st.sets[s]}</b> · ` : ''}Legs <b>${st.legs[s]}</b></span>
        <span>Ø <b>${avg(L.visits, s)}</b></span><span>Letzte <b>${last ? (last.bust ? 'Bust' : last.score) : '–'}</b></span></div>
    </div>`;
  };
  const quick = [26, 41, 45, 60, 81, 85, 100, 140, 180];
  const modeSwitch = `<nav class="seg c-mode small-seg"><button class="${mode === 'visit' ? 'on' : ''}" data-mode="visit">Aufnahme</button><button class="${mode === 'dart' ? 'on' : ''}" data-mode="dart">Je Dart</button></nav>`;
  const pd = pending();
  const visitPad = `
      <div class="c-display"><span class="mut small">${st.winner ? 'Spiel beendet' : esc(sideName(m, st.toThrow)) + ' wirft'}</span><b id="disp">${input || '0'}</b></div>
      <div class="c-quick">${quick.map(q => `<button class="btn" data-q="${q}">${q}</button>`).join('')}</div>
      <div class="c-keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button class="btn" data-k="${n}">${n}</button>`).join('')}
        <button class="btn" data-k="del" aria-label="Löschen">⌫</button><button class="btn" data-k="0">0</button>
        <button class="btn primary" data-k="ok">OK</button></div>
      <div class="c-actions"><button class="btn" id="undo" ${L.visits.length ? '' : 'disabled'}>↶ Rückgängig</button>
        <button class="btn" data-q="0">Kein Score</button></div>`;
  const dartPad = `
      <div class="c-display"><span class="mut small">${st.winner ? 'Spiel beendet' : esc(sideName(m, st.toThrow)) + ' wirft'}</span>
        <span class="c-darts">${[0, 1, 2].map(i => `<i class="${pd[i] ? 'set' : ''}">${pd[i] ? dartLabel(pd[i]) : '–'}</i>`).join('')}</span><b id="disp">${pendingSum()}</b></div>
      <div class="c-mult">${[[1, 'Single'], [2, 'Double'], [3, 'Triple']].map(([v, l]) => `<button class="btn ${mult === v ? 'primary' : ''}" data-mult="${v}">${l}</button>`).join('')}</div>
      <div class="c-dkeys">${Array.from({length: 20}, (_, i) => `<button class="btn" data-d="${i + 1}">${i + 1}</button>`).join('')}
        <button class="btn" data-d="25">${mult >= 2 ? 'Bull' : '25'}</button><button class="btn" data-d="0">0 / Fehl</button></div>
      <div class="c-actions"><button class="btn" id="dback" ${L.visits.length || pd.length ? '' : 'disabled'}>↶ ${pd.length ? 'Dart zurück' : 'Rückgängig'}</button>
        <button class="btn" id="dcommit" ${pd.length ? '' : 'disabled'}>Aufnahme beenden</button></div>`;
  app.innerHTML = head + `
    <div class="c-info"><span>${esc(m.round)} · ${esc(fmt)}</span>${modeSwitch}<span>${m.sets_to_win ? `Set ${st.setNo} · ` : ''}Leg ${st.legNo}</span></div>
    <div class="c-board">${side('a')}${side('b')}</div>
    <div class="c-pad">${mode === 'dart' ? dartPad : visitPad}
    </div>
    ${dialogHtml(c)}`;
  bindPad();
  paintSync();
}

function dialogHtml(c) {
  if (!dialog) return '';
  if (dialog.type === 'checkout') {
    const opts = [1, 2, 3].filter(n => n >= dialog.min);
    return `<div class="modal-back"><div class="modal card stack" style="text-align:center">
      <h2>Checkout ${dialog.base.score}! 🎯</h2>
      <p>Mit dem wievielten Dart?</p>
      <div class="c-choose">${opts.map(n => `<button class="btn primary big" data-darts="${n}">${n}.</button>`).join('')}</div>
      ${dialog.askDouble ? `<p>Wie viele Darts aufs Doppel (in dieser Aufnahme)?</p>
        <div class="c-choose" id="dd">${[1, 2, 3].map(n => `<button class="btn big ${n === 1 ? 'primary' : ''}" data-dd="${n}">${n}</button>`).join('')}</div>` : ''}
      <button class="btn ghost" data-cancel>Abbrechen</button></div></div>`;
  }
  if (dialog.type === 'end') {
    const {m, st} = c, w = st.winner;
    const res = m.sets_to_win ? `${st.sets.a}:${st.sets.b} Sets` : `${st.legs.a}:${st.legs.b} Legs`;
    return `<div class="modal-back"><div class="modal card stack" style="text-align:center">
      <h2>Spiel beendet</h2><p class="c-winner">${esc(sideName(m, w))} gewinnt</p><p class="big-num">${res}</p>
      ${statsTable(matchStats(L.visits), [sideName(m, 'a'), sideName(m, 'b')])}
      <p class="small mut">Bitte beide Spieler bestätigen lassen. Danach wird das Ergebnis gemeldet und das nächste Spiel geladen.</p>
      <button class="btn primary big" id="confirm">Ergebnis bestätigen</button>
      <button class="btn ghost" id="fix">Letzte Aufnahme korrigieren</button></div></div>`;
  }
  return '';
}

function bindPad() {
  const disp = () => { const d = document.getElementById('disp'); if (d) d.textContent = input || '0'; };
  app.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
    const k = b.dataset.k;
    if (k === 'del') input = input.slice(0, -1);
    else if (k === 'ok') return submitScore(+(input || 0));
    else if (input.length < 3) input = (input + k).replace(/^0+(?=\d)/, '');
    disp();
  });
  app.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { input = ''; submitScore(+b.dataset.q); });
  const u = document.getElementById('undo'); if (u) u.onclick = undo;
  app.querySelectorAll('.c-info [data-mode]').forEach(b => b.onclick = () => { if (b.dataset.mode !== mode) { setMode(b.dataset.mode); input = ''; render(); } });
  app.querySelectorAll('[data-mult]').forEach(b => b.onclick = () => { mult = mult === +b.dataset.mult ? 1 : +b.dataset.mult; render(); });
  app.querySelectorAll('[data-d]').forEach(b => b.onclick = () => addDart(+b.dataset.d));
  const db_ = document.getElementById('dback'); if (db_) db_.onclick = dartBack;
  const dc = document.getElementById('dcommit'); if (dc) dc.onclick = () => { const c = current(); if (c && pending().length) commitDarts(c, {}); };
  // Dialoge
  let dd = 1;
  app.querySelectorAll('[data-dd]').forEach(b => b.onclick = () => {
    dd = +b.dataset.dd; app.querySelectorAll('[data-dd]').forEach(x => x.classList.toggle('primary', x === b));
  });
  app.querySelectorAll('[data-darts]').forEach(b => b.onclick = () => {
    const v = {...dialog.base, darts: +b.dataset.darts, darts_on_double: dialog.askDouble ? Math.min(dd, +b.dataset.darts) : null};
    dialog = null; addVisit(v);
  });
  const cancel = app.querySelector('[data-cancel]'); if (cancel) cancel.onclick = () => { dialog = null; render(); };
  const conf = document.getElementById('confirm'); if (conf) conf.onclick = finishMatch;
  const fix = document.getElementById('fix'); if (fix) fix.onclick = undo;
}

/* Tastatur am Tablet/PC */
document.addEventListener('keydown', e => {
  if (!current() || dialog || mode === 'dart') return;
  if (/^\d$/.test(e.key) && input.length < 3) input = (input + e.key).replace(/^0+(?=\d)/, '');
  else if (e.key === 'Backspace') input = input.slice(0, -1);
  else if (e.key === 'Enter') return submitScore(+(input || 0));
  else return;
  const d = document.getElementById('disp'); if (d) d.textContent = input || '0';
});

function flashError(msg) {
  const d = document.querySelector('.c-display');
  if (d) { d.classList.add('shake'); setTimeout(() => d.classList.remove('shake'), 500); }
  let t = document.getElementById('toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(flashError.t); flashError.t = setTimeout(() => t.classList.remove('on'), 2800);
  input = ''; const disp = document.getElementById('disp'); if (disp) disp.textContent = '0';
}

function paintSync() {
  const el = document.getElementById('sync'); if (!el) return;
  const n = pendingOps();
  if (sync.state === 'error') {
    el.innerHTML = `<span class="sync bad">⚠ ${esc(sync.error)}</span> <button class="btn small" id="srv">Serverstand laden</button>`;
    document.getElementById('srv').onclick = resetToServer;
  } else if (sync.state === 'offline') {
    const s = sync.since ? Math.round((Date.now() - sync.since) / 1000) : 0;
    el.innerHTML = `<span class="sync ${s > 60 ? 'bad' : 'warn'}">● Keine Verbindung${n ? ` · ${n} wartet` : ''} – wird wiederholt</span>`;
  } else if (n) el.innerHTML = `<span class="sync warn">● ${n} wird gesendet …</span>`;
  else el.innerHTML = `<span class="sync ok">● gespeichert</span>`;
}

/* ---------------- Bildschirm an lassen ---------------- */
let lock = null;
async function wakeLock() {
  try { if ('wakeLock' in navigator) lock = await navigator.wakeLock.request('screen'); } catch { /* nicht unterstützt */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { wakeLock(); refresh(false); flush(); } });

/* ---------------- Zweites Gerät erkennen ---------------- */
let presenceStarted = false;
function startPresence() {
  presenceStarted = true;
  if (!db.boardPresence) return;
  try {
    db.boardPresence(server.board.id, {device: DEVICE, since: Date.now()}, list => {
      const before = others.length;
      others = list.filter(x => x.key !== DEVICE);
      if (before !== others.length) render();
    });
  } catch { /* Echtzeit nicht verfügbar – kein Hinweis */ }
}

if ('serviceWorker' in navigator && !window.__DART_DB__) navigator.serviceWorker.register('sw.js').catch(() => {});
start();
