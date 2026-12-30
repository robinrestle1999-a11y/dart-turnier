/* =========================================================================
   Training – Solo-Spiel gegen einen virtuellen Gegner
   Gegner: Computer nach Spielstärke oder ein Spieler aus der Datenbank, der
   nach seinen Turnierwerten wirft (js/engine/bot.js).
   Alles bleibt auf diesem Gerät (localStorage): laufendes Spiel und Verlauf.
   Turnierdaten und Spielerstatistik werden nie verändert.
   Seite a = Mensch, Seite b = Gegner.
   ========================================================================= */
import {isConfigured, api} from './db.js';
import {esc, toast, confirmDialog} from './ui/common.js';
import {matchState, applyVisit, minDartsToFinish, checkout, computeStats} from './engine/x01.js';
import {LEVELS, levelSkill, fitPlayer, throwVisit} from './engine/bot.js';
import {packVisits, renderTrainingStats, gameRows, bindGames} from './training-stats.js';
import {setupHelp} from './ui/help.js';
setupHelp({context: () => statsView ? 'trainingsstatistik' : 'training', position: 'top'});

const app = document.getElementById('app');
var statsView = null;                      // offene Statistikseite (var: die Hilfe fragt evtl. früher)
const K = {game: 'dart-training:game', cfg: 'dart-training:cfg', hist: 'dart-training:history'};
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const store = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* privat/voll – Spiel läuft trotzdem */ } };
const de = (x, n = 1) => x === null || x === undefined ? '–' : x.toFixed(n).replace('.', ',');
const OUT = {double: 'Double-Out', single: 'Single-Out', master: 'Master-Out'};

const cfg = {kind: 'level', opp: 'l3', name: '', start: 501, out: 'double', legs: 2, first: 'random', mode: 'visit', fast: false, ...load(K.cfg, {})};
const saveCfg = () => store(K.cfg, cfg);
let players = null, playersErr = false;    // Gegner aus der Datenbank
let q = '';
let G = load(K.game, null);                // {me, opp:{name, skill, note}, start, out, legs, first, visits, pending}
let input = '', mult = 1, dialog = null, bot = null, botTimer = null;

/* ---------------- Einrichtung ---------------- */
async function loadPlayers() {
  if (!isConfigured()) { players = []; return; }
  try {
    const db = await api();
    players = (await db.trainingOpponents()).map(p => ({...p, skill: fitPlayer(p), avg: p.points / p.darts * 3})).filter(p => p.skill).sort((a, b) => b.avg - a.avg);
    playersErr = false;
  } catch { players = []; playersErr = true; }
  if (statsView) statsView.setPlayers(players);
  else if (!G && cfg.kind === 'player') renderSetup();   // sonst nicht neu zeichnen: der Name wird evtl. gerade getippt
}

function chosen() {
  if (cfg.kind === 'level') { const l = LEVELS.find(x => x.id === cfg.opp) || LEVELS[2]; return {name: l.name, skill: levelSkill(l.avg), note: `Ø ca. ${l.avg}`}; }
  const p = (players || []).find(x => x.id === cfg.opp);
  return p ? {name: p.name, skill: p.skill, note: `Ø ${de(p.avg)} im Turnier`} : null;
}

function oppCards() {
  if (cfg.kind === 'level') return LEVELS.map(l => `<button type="button" class="t-opp ${l.id === cfg.opp ? 'on' : ''}" data-opp="${l.id}" aria-pressed="${l.id === cfg.opp}"><b>${l.name}</b><span>Average ca. ${l.avg}</span></button>`).join('');
  if (!players) return '<p class="mut">Spieler werden geladen …</p>';
  if (playersErr) return '<div class="stack"><p class="mut">Die Spieler konnten nicht geladen werden. Gegen den Computer kannst du auch ohne Verbindung spielen.</p><button type="button" class="btn" id="retry">Erneut versuchen</button></div>';
  const list = players.filter(p => !q || p.name.toLowerCase().includes(q));
  if (!list.length) return `<p class="mut">${q ? 'Kein Treffer.' : 'Noch keine Spieler mit genug Wurfdaten. Dafür braucht es ein gespieltes Turnier.'}</p>`;
  return list.map(p => `<button type="button" class="t-opp ${p.id === cfg.opp ? 'on' : ''}" data-opp="${p.id}" aria-pressed="${p.id === cfg.opp}"><b>${esc(p.name)}</b>
    <span>Ø ${de(p.avg)} · ${p.finish_visits ? `checkt ${de(p.finishes / p.finish_visits * 100, 0)} %` : 'Checkquote geschätzt'}</span></button>`).join('');
}

const seg = (name, opts) => `<nav class="seg">${opts.map(([v, l]) => `<button type="button" class="${String(cfg[name]) === String(v) ? 'on' : ''}" data-set="${name}" data-v="${v}">${l}</button>`).join('')}</nav>`;

function renderStats() {
  document.body.className = '';
  app.innerHTML = `<header class="topbar"><a class="row brandlink" href="index.html"><div class="logo sm"></div><b>Training</b></a>
      <button type="button" class="btn small" id="back">← Zurück</button></header><main class="t-setup t-stats stack" id="main"></main>`;
  document.getElementById('back').onclick = () => { location.hash = ''; };
  statsView = renderTrainingStats(document.getElementById('main'), {games: load(K.hist, []), players, meId: cfg.meId || '', on: {
    me: id => { cfg.meId = id; saveCfg(); },
    clear: async () => { if (await confirmDialog('Verlauf löschen', 'Alle Trainingsspiele auf diesem Gerät löschen? Das lässt sich nicht rückgängig machen.', 'Löschen', true)) { store(K.hist, null); location.hash = ''; } }}});
  scrollTo(0, 0);
}
/** Seite nach Adresse: #statistik oder Einrichtung */
function home() { statsView = null; if (location.hash === '#statistik' && load(K.hist, []).length) renderStats(); else renderSetup(); }
window.addEventListener('hashchange', () => { if (!G) { home(); scrollTo(0, 0); } });
let rz = null; window.addEventListener('resize', () => { clearTimeout(rz); const w = innerWidth; rz = setTimeout(() => { if (statsView && w !== lastW) { lastW = w; statsView.redraw(); } }, 200); });
let lastW = innerWidth;

function renderSetup() {
  document.body.className = '';
  const hist = load(K.hist, []);
  app.innerHTML = `<header class="topbar"><a class="row brandlink" href="index.html"><div class="logo sm"></div><b>Training</b></a>
      <a class="tab" href="index.html">Startseite</a></header>
    <main class="t-setup stack">
      <div class="card stack"><h2>Gegner</h2>
        ${seg('kind', [['level', 'Computer'], ['player', 'Spieler aus der Datenbank']])}
        ${cfg.kind === 'player' && players && players.length > 8 ? `<input id="q" placeholder="Spieler suchen …" aria-label="Spieler suchen" value="${esc(q)}" style="width:100%">` : ''}
        <div class="t-opps" id="opps">${oppCards()}</div>
        ${cfg.kind === 'player' ? '<p class="small mut">Der Gegner wirft so stark, wie dieser Spieler im Turnier gepunktet und gecheckt hat. Die Würfe selbst sind zufällig.</p>' : ''}
      </div>
      <div class="card stack"><h2>Spiel</h2>
        <label>Dein Name<input id="me" maxlength="24" placeholder="Ich" value="${esc(cfg.name)}"></label>
        <label>Punkte</label>${seg('start', [[301, '301'], [501, '501'], [701, '701']])}
        <label>Ausstieg</label>${seg('out', [['double', 'Double-Out'], ['single', 'Single-Out'], ['master', 'Master-Out']])}
        <label>Legs</label>${seg('legs', [[1, '1 Leg'], [2, 'Best of 3'], [3, 'Best of 5'], [4, 'Best of 7']])}
        <label>Anwurf</label>${seg('first', [['random', 'Zufall'], ['a', 'Ich'], ['b', 'Gegner']])}
      </div>
      ${histHtml(hist)}
      <button class="btn primary big t-go" id="go" ${chosen() ? '' : 'disabled'}>${chosen() ? 'Training starten' : 'Bitte einen Gegner wählen'}</button>
    </main>`;
  const pick = () => {
    app.querySelectorAll('[data-opp]').forEach(b => b.onclick = () => { cfg.opp = b.dataset.opp; saveCfg();
      app.querySelectorAll('[data-opp]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
      const go = document.getElementById('go'); go.disabled = !chosen(); if (chosen()) go.textContent = 'Training starten'; });
    const r = document.getElementById('retry'); if (r) r.onclick = () => { players = null; playersErr = false; renderSetup(); loadPlayers(); };
  };
  pick();
  const qi = document.getElementById('q'); if (qi) qi.oninput = () => { q = qi.value.trim().toLowerCase(); document.getElementById('opps').innerHTML = oppCards(); pick(); };
  document.getElementById('me').oninput = e => { cfg.name = e.target.value.trim(); saveCfg(); };
  app.querySelectorAll('[data-set]').forEach(b => b.onclick = () => {
    const k = b.dataset.set, v = b.dataset.v; if (String(cfg[k]) === v) return;
    cfg[k] = k === 'start' || k === 'legs' ? +v : v;
    if (k === 'kind') { cfg.opp = v === 'level' ? 'l3' : ''; q = ''; }
    saveCfg(); const y = scrollY; renderSetup(); scrollTo(0, y);
  });
  document.getElementById('go').onclick = () => { const o = chosen(); if (o) begin(o); };
  bindGames(app, hist);
}

function histHtml(h) {
  if (!h.length) return '';
  const darts = h.reduce((a, x) => a + x.darts, 0), pts = h.reduce((a, x) => a + x.points, 0), hf = Math.max(0, ...h.map(x => x.finish));
  const t = (l, v) => `<div class="stat-tile"><span>${l}</span><b>${v}</b></div>`;
  return `<div class="card stack"><div class="row"><h2 style="margin:0">Deine Trainingsspiele</h2><div class="spacer"></div><a class="btn small" href="#statistik">Ganze Statistik</a></div>
    <div class="stat-tiles t-tiles">${t('Siege', `${h.filter(x => x.won).length} / ${h.length}`)}${t('Average', de(darts ? pts / darts * 3 : null))}${t('Bestes Spiel', de(Math.max(...h.map(x => x.avg))))}${t('Höchstes Finish', hf || '–')}</div>
    <div class="tscroll"><table><thead><tr><th>Datum</th><th>Gegner</th><th>Ergebnis</th><th>Ø</th></tr></thead><tbody>${gameRows(h.slice(0, 5))}</tbody></table></div></div>`;
}

/* ---------------- Spiel ---------------- */
function begin(opp) {
  G = {me: cfg.name || 'Ich', opp, start: cfg.start, out: cfg.out, legs: cfg.legs, visits: [], pending: [], done: false,
    first: cfg.first === 'random' ? (Math.random() < .5 ? 'a' : 'b') : cfg.first};
  input = ''; mult = 1; dialog = null; saveGame();
  if (cfg.first === 'random') toast(`${G.first === 'a' ? G.me : opp.name} beginnt`);
  scrollTo(0, 0); next();
}
const saveGame = () => store(K.game, G);
const state = () => matchState({format: {sets: 0, legs: G.legs}, startScore: G.start, out: G.out, firstStarter: G.first, visits: G.visits});
const nameOf = s => s === 'a' ? G.me : G.opp.name;

function push(v) {
  const st = state(), side = st.toThrow;
  G.visits.push({...v, side, set_no: 1, leg_no: st.legNo, visit_no: st.visitNo[side] + 1, seq_no: G.visits.length + 1});
  G.pending = []; input = ''; mult = 1; saveGame();
  const after = state();
  if (v.checkout && !after.winner) toast(`Leg für ${nameOf(side)} – ${after.legs.a}:${after.legs.b}`);
  next();
}

function next() {
  const st = state();
  if (st.winner) { record(st); dialog = {type: 'end'}; }
  else if (st.toThrow === 'b') return botTurn(st);
  render();
}

function botTurn(st) {
  const v = throwVisit(st.rest.b, G.opp.skill, G.out);
  bot = {v, shown: 0};
  render();
  const step = cfg.fast ? 220 : 750;
  const tick = () => {
    if (!bot) return;
    if (bot.shown < v.darts.length) { bot.shown++; render(); botTimer = setTimeout(tick, bot.shown === v.darts.length ? step * 1.6 : step); return; }
    bot = null;
    push({score: v.score, darts: v.count, bust: v.bust, checkout: v.checkout});
  };
  botTimer = setTimeout(tick, step);
}
const stopBot = () => { clearTimeout(botTimer); bot = null; };

/** eigene letzte Aufnahme zurücknehmen (mit der Antwort des Gegners darauf) */
function undo() {
  if (G.pending.length) { G.pending.pop(); saveGame(); return render(); }
  if (!G.visits.some(v => v.side === 'a')) return;
  stopBot(); dialog = null;
  while (G.visits.length && G.visits[G.visits.length - 1].side === 'b') G.visits.pop();
  G.visits.pop(); input = '';
  if (G.done) { store(K.hist, load(K.hist, []).filter(x => x.at !== G.done)); G.done = false; }
  saveGame(); next();
}

function submit(score) {
  const st = state(); if (st.winner || st.toThrow !== 'a' || bot || dialog) return;
  const rest = st.rest.a, r = applyVisit(rest, score, G.out);
  if (r.invalid) return flash(r.invalid);
  if (r.checkout) {
    const min = minDartsToFinish(rest, G.out) || 1;
    if (min === 3) return push({score, darts: 3, bust: false, checkout: true});
    dialog = {type: 'checkout', score, min}; return render();
  }
  if (r.bust) toast('Überworfen!');
  push({score, darts: 3, bust: r.bust, checkout: false});
}

const label = d => d.v === 0 ? '0' : d.v === 50 ? 'Bull' : d.v === 25 ? '25' : (d.m === 3 ? 'T' : d.m === 2 ? 'D' : '') + d.n;
const sum = ds => ds.reduce((a, d) => a + d.v, 0);
function addDart(n) {
  const st = state(); if (st.winner || st.toThrow !== 'a' || bot || dialog) return;
  if (n === 25 && mult === 3) { mult = 1; render(); return flash('Ein Triple-Bull gibt es nicht.'); }
  const d = n === 0 ? {n: 0, m: 1, v: 0} : {n, m: mult, v: n * mult};
  mult = 1; G.pending.push(d);
  const left = st.rest.a - sum(G.pending), fin = G.out === 'single' ? d.v > 0 : G.out === 'master' ? d.m >= 2 : d.m === 2;
  const score = sum(G.pending), count = G.pending.length;
  if (left === 0 && fin) return push({score, darts: count, bust: false, checkout: true});
  if (left <= 0 || (G.out !== 'single' && left < 2)) { toast('Überworfen!'); return push({score, darts: 3, bust: true, checkout: false}); }
  if (count === 3) return push({score, darts: 3, bust: false, checkout: false});
  saveGame(); render();
}

const stats = () => { const s = Object.fromEntries(computeStats(G.visits.map(v => ({...v, entry: v.side, match: 'm'}))).map(x => [x.entry, x])); return s; };

function record(st) {
  if (G.done) return;
  const s = stats().a, own = G.visits.filter(v => v.side === 'a');
  G.done = Date.now(); saveGame();
  store(K.hist, [{at: G.done, opp: G.opp.name, start: G.start, out: G.out, la: st.legs.a, lb: st.legs.b, won: st.winner === 'a',
    avg: s ? s.average : 0, darts: s ? s.darts : 0, points: own.reduce((a, v) => a + (v.bust ? 0 : v.score), 0), finish: s ? s.highestFinish : 0, first: G.first, v: packVisits(G.visits)}, ...load(K.hist, [])].slice(0, 500));
}

/* ---------------- Darstellung ---------------- */
function render() {
  document.body.className = 'counter';
  const st = state(), s = stats(), mode = cfg.mode;
  const side = x => {
    const on = !st.winner && st.toThrow === x;
    const inVisit = !on ? [] : x === 'b' ? (bot ? bot.v.darts.slice(0, bot.shown) : []) : G.pending;
    const raw = st.rest[x] - sum(inVisit), bust = x === 'b' && bot && bot.v.bust && bot.shown === bot.v.darts.length;
    const rest = bust ? st.rest[x] : Math.max(0, raw);
    const hint = on && x === 'a' && rest <= 170 ? checkout(rest, 3 - inVisit.length, G.out) : null;
    const last = [...G.visits].reverse().find(v => v.side === x && v.leg_no === st.legNo);
    return `<div class="c-side ${on ? 'on' : ''}"><div class="c-name">${st.starter === x ? '<i class="c-dot" title="Anwurf in diesem Leg"></i>' : ''}${esc(nameOf(x))}</div>
      <div class="c-rest">${rest}</div><div class="c-hint">${hint ? hint.join(' · ') : '&nbsp;'}</div>
      <div class="c-stats"><span>Legs <b>${st.legs[x]}</b></span><span>Ø <b>${s[x] ? de(s[x].average) : '–'}</b></span><span>Letzte <b>${last ? (last.bust ? 'Bust' : last.score) : '–'}</b></span></div></div>`;
  };
  const canUndo = G.pending.length || G.visits.some(v => v.side === 'a');
  const slots = ds => `<span class="c-darts">${[0, 1, 2].map(i => `<i class="${ds[i] ? 'set' : ''}">${ds[i] ? label(ds[i]) : '–'}</i>`).join('')}</span>`;
  let pad;
  if (bot) {
    const ds = bot.v.darts.slice(0, bot.shown), end = bot.shown === bot.v.darts.length;
    pad = `<div class="t-bot"><span class="mut">${esc(G.opp.name)} wirft</span>${slots(ds)}
        <strong class="${end && bot.v.bust ? 'bust' : end && bot.v.checkout ? 'co' : ''}">${end && bot.v.bust ? 'Überworfen' : end && bot.v.checkout ? 'Checkout!' : sum(ds)}</strong></div>
      <div class="c-actions"><button class="btn" id="undo" ${canUndo ? '' : 'disabled'}>↶ Rückgängig</button><button class="btn" id="fast" aria-pressed="${cfg.fast}">Tempo: ${cfg.fast ? 'schnell' : 'normal'}</button></div>`;
  } else if (mode === 'dart') {
    pad = `<div class="c-display"><span class="mut small">Du wirfst</span>${slots(G.pending)}<b id="disp">${sum(G.pending)}</b></div>
      <div class="c-mult">${[[1, 'Single'], [2, 'Double'], [3, 'Triple']].map(([v, l]) => `<button class="btn ${mult === v ? 'primary' : ''}" data-mult="${v}">${l}</button>`).join('')}</div>
      <div class="c-dkeys">${Array.from({length: 20}, (_, i) => `<button class="btn" data-d="${i + 1}">${i + 1}</button>`).join('')}<button class="btn" data-d="25">${mult === 2 ? 'Bull' : '25'}</button><button class="btn" data-d="0">0 / Fehl</button></div>
      <div class="c-actions"><button class="btn" id="undo" ${canUndo ? '' : 'disabled'}>↶ ${G.pending.length ? 'Dart zurück' : 'Rückgängig'}</button><button class="btn" id="rest0" ${G.pending.length ? '' : 'disabled'}>Aufnahme beenden</button></div>`;
  } else {
    pad = `<div class="c-display"><span class="mut small">Du wirfst</span><b id="disp">${input || '0'}</b></div>
      <div class="c-quick">${[26, 41, 45, 60, 81, 85, 100, 140, 180].map(n => `<button class="btn" data-q="${n}">${n}</button>`).join('')}</div>
      <div class="c-keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button class="btn" data-k="${n}">${n}</button>`).join('')}<button class="btn" data-k="del" aria-label="Löschen">⌫</button><button class="btn" data-k="0">0</button><button class="btn primary" data-k="ok">OK</button></div>
      <div class="c-actions"><button class="btn" id="undo" ${canUndo ? '' : 'disabled'}>↶ Rückgängig</button><button class="btn" data-q="0">Kein Score</button></div>`;
  }
  app.innerHTML = `<header class="c-head"><div class="logo sm"></div><b>Training</b><div class="spacer"></div><button class="btn ghost small" id="quit">Beenden</button></header>
    <div class="c-info"><span>${G.start} · ${OUT[G.out]} · ${G.legs === 1 ? '1 Leg' : `Best of ${G.legs * 2 - 1}`}</span>
      <nav class="seg small-seg"><button class="${mode === 'visit' ? 'on' : ''}" data-mode="visit">Aufnahme</button><button class="${mode === 'dart' ? 'on' : ''}" data-mode="dart">Je Dart</button></nav><span>Leg ${st.legNo}</span></div>
    <div class="c-board">${side('a')}${side('b')}</div><div class="c-pad">${pad}</div>${dialogHtml(st, s)}`;
  bind();
}

function dialogHtml(st, s) {
  if (!dialog) return '';
  if (dialog.type === 'checkout') return `<div class="modal-back"><div class="modal card stack" style="text-align:center"><h2>Checkout ${dialog.score}! 🎯</h2><p>Mit dem wievielten Dart?</p>
    <div class="c-choose">${[1, 2, 3].filter(n => n >= dialog.min).map(n => `<button class="btn primary big" data-darts="${n}">${n}.</button>`).join('')}</div><button class="btn ghost" id="cancel">Abbrechen</button></div></div>`;
  const rows = [['Average', 'average', x => de(x)], ['Erste 9 Darts', 'first9', x => de(x)], ['Höchste Aufnahme', 'highest'], ['180er', 'n180'], ['100+', 'n100'], ['Höchstes Finish', 'highestFinish'], ['Bestes Leg (Darts)', 'bestLeg']];
  const cell = (x, k, f) => { const v = s[x] && s[x][k]; return !v ? '–' : f ? f(v) : v; };
  const top = (x, k) => { const a = s.a && s.a[k] || 0, b = s.b && s.b[k] || 0; if (a === b) return ''; const less = k === 'bestLeg'; const w = less ? (!b || (a && a < b) ? 'a' : 'b') : a > b ? 'a' : 'b'; return w === x ? 'top' : ''; };
  return `<div class="modal-back"><div class="modal card stack" style="text-align:center"><h2>${st.winner === 'a' ? 'Gewonnen! 🎯' : 'Diesmal verloren'}</h2>
    <p class="big-num">${st.legs.a}:${st.legs.b} Legs</p>
    <table class="c-mstats"><thead><tr><th>${esc(G.me)}</th><th></th><th>${esc(G.opp.name)}</th></tr></thead><tbody>${rows.map(([l, k, f]) => `<tr><td class="${top('a', k)}">${cell('a', k, f)}</td><th>${l}</th><td class="${top('b', k)}">${cell('b', k, f)}</td></tr>`).join('')}</tbody></table>
    <button class="btn primary big" id="again">Revanche</button>
    <div class="row" style="justify-content:center"><button class="btn" id="setup">Anderer Gegner</button><button class="btn" id="tostats">Statistik</button><button class="btn ghost" id="fix">Letzte Aufnahme korrigieren</button></div></div></div>`;
}

function leave() { stopBot(); G = null; dialog = null; input = ''; store(K.game, null); if (location.hash) history.replaceState(null, '', location.pathname + location.search); home(); scrollTo(0, 0); }

function bind() {
  const on = (id, fn) => { const e = document.getElementById(id); if (e) e.onclick = fn; };
  const all = (sel, fn) => app.querySelectorAll(sel).forEach(b => b.onclick = () => fn(b));
  all('[data-k]', b => {
    const k = b.dataset.k;
    if (k === 'ok') return submit(+(input || 0));
    typed(k === 'del' ? input.slice(0, -1) : input.length < 3 ? input + k : input);
  });
  all('[data-q]', b => { input = ''; submit(+b.dataset.q); });
  all('[data-d]', b => addDart(+b.dataset.d));
  all('[data-mult]', b => { mult = mult === +b.dataset.mult ? 1 : +b.dataset.mult; render(); });
  all('[data-mode]', b => { if (cfg.mode === b.dataset.mode) return; cfg.mode = b.dataset.mode; saveCfg(); G.pending = []; input = ''; mult = 1; saveGame(); render(); });
  all('[data-darts]', b => { const sc = dialog.score; dialog = null; push({score: sc, darts: +b.dataset.darts, bust: false, checkout: true}); });
  on('cancel', () => { dialog = null; input = ''; render(); });
  on('undo', undo); on('fix', undo);
  on('rest0', () => push({score: sum(G.pending), darts: 3, bust: false, checkout: false}));
  on('fast', () => { cfg.fast = !cfg.fast; saveCfg(); render(); });
  on('again', () => begin(G.opp));
  on('setup', leave);
  on('tostats', () => { leave(); location.hash = '#statistik'; });
  on('quit', async () => { if (!G.visits.length || await confirmDialog('Training beenden', 'Das laufende Spiel wird verworfen und nicht im Verlauf gespeichert.', 'Beenden')) leave(); });
}
function typed(s) { input = s.replace(/^0+(?=\d)/, ''); const d = document.getElementById('disp'); if (d) d.textContent = input || '0'; }
function flash(msg) { toast(msg); typed(''); const d = document.querySelector('.c-display'); if (d) { d.classList.add('shake'); setTimeout(() => d.classList.remove('shake'), 500); } }

document.addEventListener('keydown', e => {
  if (!G || bot || dialog || cfg.mode !== 'visit' || document.querySelector('.modal-back') || document.body.classList.contains('help-open')) return;
  if (/^\d$/.test(e.key)) { if (input.length < 3) typed(input + e.key); }
  else if (e.key === 'Backspace') typed(input.slice(0, -1));
  else if (e.key === 'Enter') { e.preventDefault(); submit(+(input || 0)); }
});

/* Bildschirm während des Spiels anlassen */
const wake = async () => { try { if (G && navigator.wakeLock) await navigator.wakeLock.request('screen'); } catch { /* nicht unterstützt */ } };
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
document.addEventListener('click', wake, {once: true});
if ('serviceWorker' in navigator && !window.__DART_DB__) navigator.serviceWorker.register('sw.js').catch(() => {});

if (G && Array.isArray(G.visits) && G.opp && G.opp.skill) next(); else { G = null; home(); }
loadPlayers();
