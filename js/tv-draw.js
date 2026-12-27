/*
 * Auslosungs-Show für den Hallen-Bildschirm.
 * Zeigt die festgeschriebene Auslosung (Runde 1 des Winner-Brackets) Paarung für Paarung:
 *   Lostopf (links) → Namen rattern wie ein Spielautomat und bleiben stehen (Mitte) → Paarung fliegt in die Übersicht (rechts).
 * Steuerung über tournaments.screen: {mode:'draw', step, auto}
 *   step: so viele Paarungen sind (mindestens) aufgedeckt; auto: der Bildschirm deckt selbstständig weiter auf.
 * Beim Neuladen werden bereits aufgedeckte Paarungen ohne Animation gezeigt.
 */
import {esc} from './ui/common.js';
import {entryName, walkons} from './live-data.js';

const SPIN_MS = 2300, GAP_MS = 500, FLY_MS = 900;
/** Automatik: alle AUTO_PERIOD_MS eine Paarung, gerechnet ab screen.since (gleiche Rechnung in der Turnierleitung) */
export const AUTO_PERIOD_MS = 10000;
export function drawTarget(screen, n, now = Date.now()) {
  const step = Math.min(screen.step || 0, n);
  if (!screen.auto || !screen.since) return step;
  return Math.min(n, step + 1 + Math.floor(Math.max(0, now - screen.since) / AUTO_PERIOD_MS));
}
const wait = ms => new Promise(r => setTimeout(r, ms));

export function createDrawShow() {
  let root = null, pairs = [], shown = 0, busy = false, key = '', S = null, sc = {}, autoTimer = null, gen = 0;

  /** Paarungen der ersten Runde in Baum-Reihenfolge */
  function buildPairs() {
    const r1 = S.matches.filter(m => m.bracket === 'W' && m.round_no === 1).sort((a, b) => a.position - b.position);
    return r1.map((m, i) => ({no: i + 1, a: m.entry_a, b: m.entry_b, bye: !m.entry_a || !m.entry_b}));
  }
  const name = id => id ? entryName(S, id) : 'Freilos';
  const seedOf = id => (S.entries.find(e => e.id === id) || {}).seed;
  const songs = id => id ? walkons(S, id) : [];

  function mount(app, headerHtml, qrHtml) {
    pairs = buildPairs();
    key = pairs.map(p => p.a + p.b).join();
    shown = sc.auto ? Math.max(0, drawTarget(sc, pairs.length) - 1) : Math.min(sc.step || 0, pairs.length);
    app.innerHTML = `<div class="h dr">
      ${headerHtml}
      <main class="dr-main">
        <section class="dr-pot"><h2>Lostopf</h2><div class="dr-chips"></div></section>
        <section class="dr-stage">
          <div class="dr-title">Auslosung · Runde 1</div>
          <div class="dr-count"></div>
          <div class="dr-card">
            <div class="dr-slot a"><span class="dr-seed"></span><b>?</b><i></i></div>
            <em>gegen</em>
            <div class="dr-slot b"><span class="dr-seed"></span><b>?</b><i></i></div>
          </div>
          <div class="dr-done"></div>
        </section>
        <section class="dr-list"><h2>Paarungen</h2><ol class="dr-grid one ${pairs.length > 12 ? 'n16' : ''}"></ol></section>
      </main>${qrHtml}
    </div>`;
    root = app.querySelector('.dr');
    const grid = root.querySelector('.dr-grid');
    grid.innerHTML = pairs.map(p => `<li data-no="${p.no}"><span class="no">${p.no}</span><b class="pa"></b><em>–</em><b class="pb"></b></li>`).join('');
    renderStatic();
  }

  function potEntries() {
    // alle Namen, die noch nicht gezogen wurden (Freilose sind keine Lose)
    const drawn = new Set(pairs.slice(0, shown).flatMap(p => [p.a, p.b]));
    return pairs.flatMap(p => [p.a, p.b]).filter(id => id && !drawn.has(id));
  }

  function renderStatic() {
    const pot = potEntries();
    root.querySelector('.dr-chips').className = 'dr-chips' + (pot.length > 24 ? ' many' : pot.length > 14 ? ' mid' : '');   // viele Namen → kleinere Chips, damit alle in den Lostopf passen
    root.querySelector('.dr-chips').innerHTML = pot.length ? pot.map(id => `<span class="dr-chip" data-id="${id}">${esc(name(id))}</span>`).join('') : '<p class="dr-empty">leer ✓</p>';
    pairs.forEach(p => fillRow(p, p.no <= shown));
    count();
    if (shown >= pairs.length) finale(); else if (shown === 0) idleCard();
    else showCard(pairs[shown - 1], true);
  }
  function fillRow(p, on) {
    const li = root.querySelector(`li[data-no="${p.no}"]`);
    li.classList.toggle('on', on);
    li.querySelector('.pa').textContent = on ? name(p.a) : '';
    li.querySelector('.pb').textContent = on ? name(p.b) : '';
    li.classList.toggle('bye', on && p.bye);
  }
  function count() {
    root.querySelector('.dr-count').textContent = shown >= pairs.length ? `${pairs.length} Paarungen` : `Paarung ${Math.min(shown + 1, pairs.length)} von ${pairs.length}`;
  }
  function idleCard() {
    root.querySelector('.dr-stage').classList.remove('fin');
    root.querySelector('.dr-card').classList.remove('hide');
    root.querySelector('.dr-done').innerHTML = '';
    for (const s of ['a', 'b']) setSlot(s, null, true);
  }
  function setSlot(side, id, blank = false) {
    const el = root.querySelector(`.dr-slot.${side}`);
    el.classList.remove('spin', 'land', 'bye');
    el.querySelector('b').textContent = blank ? '?' : name(id);
    const seed = !blank && id && seedOf(id);
    el.querySelector('.dr-seed').textContent = seed ? `Setzplatz ${seed}` : '';
    el.querySelector('i').innerHTML = blank ? '' : !id ? 'direkt weiter in Runde 2' : songs(id).map(x => `♪ ${esc(x)}`).join('<br>');
    if (!blank && !id) el.classList.add('bye');
  }
  function showCard(p) { root.querySelector('.dr-stage').classList.remove('fin'); root.querySelector('.dr-done').innerHTML = ''; root.querySelector('.dr-card').classList.remove('hide'); setSlot('a', p.a); setSlot('b', p.b); }

  /** Namen rattern durch und bleiben auf dem gezogenen stehen */
  async function spin(side, finalId, pool) {
    const el = root.querySelector(`.dr-slot.${side}`), b = el.querySelector('b');
    el.classList.remove('land', 'bye'); el.classList.add('spin');
    el.querySelector('i').innerHTML = ''; el.querySelector('.dr-seed').textContent = '';
    const names = pool.length ? pool.map(name) : [name(finalId)];
    const t0 = performance.now();
    let delay = 45;
    while (performance.now() - t0 < SPIN_MS) {
      b.textContent = names[Math.floor(Math.random() * names.length)];
      await wait(delay); delay = Math.min(260, delay * 1.09);   // wird langsamer wie ein auslaufendes Rad
    }
    setSlot(side, finalId);
    el.classList.add('land');
    if (finalId) root.querySelector(`.dr-chip[data-id="${finalId}"]`)?.classList.add('gone');
  }

  async function reveal(p) {
    busy = true; const my = gen;
    const alive = () => my === gen && root;
    count();
    const card = root.querySelector('.dr-card');
    card.classList.remove('hide'); root.querySelector('.dr-done').innerHTML = '';
    setSlot('a', null, true); setSlot('b', null, true);
    const pool = potEntries();
    await spin('a', p.a, pool); if (!alive()) return;
    await wait(GAP_MS);
    await spin('b', p.b, p.b ? pool.filter(x => x !== p.a) : []); if (!alive()) return;
    await wait(1200); if (!alive()) return;
    // Paarung fliegt in die Übersicht
    const li = root.querySelector(`li[data-no="${p.no}"]`);
    const from = card.getBoundingClientRect(), to = li.getBoundingClientRect();
    const ghost = document.createElement('div');
    ghost.className = 'dr-ghost';
    ghost.innerHTML = `<b>${esc(name(p.a))}</b><em>–</em><b>${esc(name(p.b))}</b>`;
    Object.assign(ghost.style, {left: from.left + 'px', top: from.top + from.height / 2 - 30 + 'px', width: from.width + 'px'});
    document.body.appendChild(ghost);
    requestAnimationFrame(() => Object.assign(ghost.style, {left: to.left + 'px', top: to.top + 'px', width: to.width + 'px', height: to.height + 'px', opacity: '.3'}));
    await wait(FLY_MS);
    ghost.remove(); if (!alive()) return;
    shown = Math.max(shown, p.no);
    fillRow(p, true); li.classList.add('new'); setTimeout(() => li.classList.remove('new'), 1500);
    root.querySelector('.dr-chips').querySelectorAll('.gone').forEach(c => c.remove());
    if (!root.querySelector('.dr-chip')) root.querySelector('.dr-chips').innerHTML = '<p class="dr-empty">leer ✓</p>';
    count();
    if (shown >= pairs.length) { await wait(600); finale(); }
    busy = false;
    next();
  }

  function finale() {
    root.querySelector('.dr-card').classList.add('hide');
    root.querySelector('.dr-stage').classList.add('fin');
    root.querySelector('.dr-done').innerHTML = `<div class="dr-final"><b>Die Auslosung<br>steht!</b><span>Viel Glück an alle ${potCount()} Starter 🎯</span></div>
      ${Array.from({length: 40}, (_, i) => `<i class="dr-conf" style="left:${(i * 37) % 100}%;animation-delay:${(i % 10) * 0.25}s;background:${['#e8b931', '#3dd68c', '#ff6b61', '#5aa9ff'][i % 4]}"></i>`).join('')}`;
  }
  const potCount = () => new Set(pairs.flatMap(p => [p.a, p.b]).filter(Boolean)).size;

  /** nächste Paarung aufdecken, wenn gewünscht */
  function next() {
    clearTimeout(autoTimer);
    if (busy || !root || shown >= pairs.length) return;
    if (shown < drawTarget(sc, pairs.length)) return reveal(pairs[shown]);
    if (sc.auto) autoTimer = setTimeout(next, 500);   // auf die nächste Ziehung warten
  }

  return {
    /** wird bei jeder Aktualisierung aufgerufen; baut nur neu auf, wenn nötig */
    update(app, s, screen, headerHtml, qrHtml) {
      S = s; const prevStep = sc.step ?? 0; sc = screen;
      const newKey = buildPairs().map(p => p.a + p.b).join();
      const restart = !screen.auto && (screen.step || 0) < prevStep && (screen.step || 0) < shown;
      if (!root || !app.contains(root) || newKey !== key || restart) { clearTimeout(autoTimer); busy = false; gen++; mount(app, headerHtml, qrHtml); }
      next();
    },
    stop() { clearTimeout(autoTimer); root = null; busy = false; gen++; },
    get shown() { return shown; },
  };
}
