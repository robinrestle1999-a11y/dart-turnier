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

/* ---------------- Lokaler Speicher ---------------- */
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(L)); } catch { /* voll/privat – Spiel läuft trotzdem */ } };
const loadLocal = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };

/* ---------------- Start ---------------- */
async function start() {
  if (!TOKEN) return fatal('Kein Zugangscode', 'Bitte den QR-Code an der Scheibe scannen.');
  if (!isConfigured()) return fatal('Nicht eingerichtet', 'Die App ist noch nicht mit der Datenbank verbunden.');
  if (params.get('k')) { localStorage.setItem('dart-counter:last', TOKEN); history.replaceState(null, '', location.pathname + '?k=' + TOKEN); }
  db = await api();
  L = loadLocal();
  // letzter bekannter Serverstand – damit nach Neuladen auch ohne Netz weitergezählt werden kann
  try { server = JSON.parse(localStorage.getItem(KEY + ':srv') || 'null'); } catch { server = null; }
  await refresh(true);
  setInterval(() => { if (!pendingOps()) refresh(false); }, 5000);
  setInterval(flush, 3000);
  window.addEventListener('online', flush);
  wakeLock();
}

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
    L = m ? {matchId: m.id, first: m.first_starter, visits: (m.visits || []).map(v => ({...v, synced: true})), ops: [], finished: false} : null;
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
  dialog = null; save(); setSync(L.ops.length ? 'pending' : 'ok'); flush(); render();
}

function startMatch(first) {
  L.first = first; save();
  queue({type: 'start', first});
  render();
}

function finishMatch() {
  L.finished = true; dialog = null;
  queue({type: 'finish'});
  render();
}

/* ---------------- Darstellung ---------------- */
const sideName = (m, s) => (m[s] && m[s].name) || '?';
function avg(visits, side) {
  const vs = visits.filter(v => v.side === side);
  const d = vs.reduce((a, v) => a + v.darts, 0), p = vs.reduce((a, v) => a + (v.bust ? 0 : v.score), 0);
  return d ? (p / d * 3).toFixed(1) : '–';
}

function render() {
  if (!server) return;
  const b = server.board, t = server.tournament, m = server.match;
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
      <p class="small mut">${esc(t.name)}</p></div></div>`;
    return paintSync();
  }
  const fmt = formatLabel({sets: m.sets_to_win || 0, legs: m.legs_to_win});
  if (m.status === 'queued' && !L.first) {
    app.innerHTML = head + `<div class="center c-wait"><div class="card stack" style="max-width:560px;width:100%;text-align:center">
      <span class="mut small">${esc(m.round)} · ${esc(fmt)}</span>
      <h1 class="c-vs">${esc(sideName(m, 'a'))}<span>gegen</span>${esc(sideName(m, 'b'))}</h1>
      <p>Wer wirft an? <span class="mut small">(z. B. nach Ausbullen)</span></p>
      <div class="c-choose"><button class="btn primary big" data-first="a">${esc(sideName(m, 'a'))}</button>
        <button class="btn primary big" data-first="b">${esc(sideName(m, 'b'))}</button></div>
      <p class="small mut">${t.start_score} · ${t.out_mode === 'double' ? 'Double-Out' : t.out_mode === 'master' ? 'Master-Out' : 'Single-Out'}</p>
    </div></div>`;
    app.querySelectorAll('[data-first]').forEach(x => x.onclick = () => startMatch(x.dataset.first));
    return paintSync();
  }

  const c = current(), st = c.st;
  if (st.winner && !dialog) dialog = {type: 'end'};
  const side = s => {
    const on = !st.winner && st.toThrow === s, rest = st.rest[s];
    const hint = on && rest <= 170 ? checkout(rest, 3, t.out_mode) : null;
    const last = [...L.visits].reverse().find(v => v.side === s && v.set_no === st.setNo && v.leg_no === st.legNo);
    return `<div class="c-side ${on ? 'on' : ''}">
      <div class="c-name">${st.starter === s ? '<i class="c-dot" title="Anwurf in diesem Leg"></i>' : ''}${esc(sideName(m, s))}</div>
      <div class="c-rest">${rest}</div>
      <div class="c-hint">${hint ? hint.join(' · ') : '&nbsp;'}</div>
      <div class="c-stats"><span>${m.sets_to_win ? `Sätze <b>${st.sets[s]}</b> · ` : ''}Legs <b>${st.legs[s]}</b></span>
        <span>Ø <b>${avg(L.visits, s)}</b></span><span>Letzte <b>${last ? (last.bust ? 'Bust' : last.score) : '–'}</b></span></div>
    </div>`;
  };
  const quick = [26, 41, 45, 60, 81, 85, 100, 140, 180];
  app.innerHTML = head + `
    <div class="c-info"><span>${esc(m.round)} · ${esc(fmt)}</span><span>${m.sets_to_win ? `Satz ${st.setNo} · ` : ''}Leg ${st.legNo}</span></div>
    <div class="c-board">${side('a')}${side('b')}</div>
    <div class="c-pad">
      <div class="c-display"><span class="mut small">${st.winner ? 'Spiel beendet' : esc(sideName(m, st.toThrow)) + ' wirft'}</span><b id="disp">${input || '0'}</b></div>
      <div class="c-quick">${quick.map(q => `<button class="btn" data-q="${q}">${q}</button>`).join('')}</div>
      <div class="c-keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button class="btn" data-k="${n}">${n}</button>`).join('')}
        <button class="btn" data-k="del" aria-label="Löschen">⌫</button><button class="btn" data-k="0">0</button>
        <button class="btn primary" data-k="ok">OK</button></div>
      <div class="c-actions"><button class="btn" id="undo" ${L.visits.length ? '' : 'disabled'}>↶ Rückgängig</button>
        <button class="btn" data-q="0">Kein Score</button></div>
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
    const res = m.sets_to_win ? `${st.sets.a}:${st.sets.b} Sätze` : `${st.legs.a}:${st.legs.b} Legs`;
    return `<div class="modal-back"><div class="modal card stack" style="text-align:center">
      <h2>Spiel beendet</h2><p class="c-winner">${esc(sideName(m, w))} gewinnt</p><p class="big-num">${res}</p>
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
  if (!current() || dialog) return;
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
