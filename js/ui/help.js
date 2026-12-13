/*
 * Hilfe: Knopf "?" (unten rechts) öffnet ein Seitenfenster.
 * - öffnet direkt das Thema, das zur aktuellen Seite passt (context())
 * - Inhaltsverzeichnis, Suche, Zurück/Weiter zum Durchlesen von vorne bis hinten
 * - beim allerersten Besuch ein kleiner Hinweis neben dem Knopf
 */
import {TOPICS} from './help-content.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const plain = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const byId = id => TOPICS.find(t => t.id === id);

let panel, btn, ctxFn = () => 'start', current = null;

export function setupHelp({context, position = 'bottom'} = {}) {
  if (context) ctxFn = context;
  btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'help-btn' + (position === 'top' ? ' top' : '');
  btn.setAttribute('aria-label', 'Hilfe öffnen'); btn.title = 'Hilfe';
  btn.innerHTML = '<span>?</span><em>Hilfe</em>';
  btn.onclick = () => (panel?.classList.contains('on') ? close() : open());
  document.body.appendChild(btn);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && panel?.classList.contains('on')) close(); });
  firstVisitHint(position);
}

export function open(id) {
  build();
  const ctx = id || ctxFn();
  showTopic(byId(ctx) ? ctx : 'start');
  panel.classList.add('on'); document.body.classList.add('help-open');
  panel.querySelector('.help-body').focus({preventScroll: true});
  try { localStorage.setItem('dart:help-seen', '1'); } catch { /* egal */ }
  document.querySelector('.help-tip')?.remove();
}
function close() { panel?.classList.remove('on'); document.body.classList.remove('help-open'); }

function build() {
  if (panel) return;
  panel = document.createElement('aside');
  panel.className = 'help-panel'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Hilfe');
  panel.innerHTML = `<div class="help-head">
      <b>Hilfe</b><input type="search" class="help-search" placeholder="Suchen, z. B. Passwort, QR, Ergebnis …" aria-label="Hilfe durchsuchen">
      <button type="button" class="help-x" aria-label="Hilfe schließen">✕</button></div>
    <div class="help-body" tabindex="-1"></div>`;
  document.body.appendChild(panel);
  const back = document.createElement('div'); back.className = 'help-backdrop'; back.onclick = close; document.body.appendChild(back);
  panel.querySelector('.help-x').onclick = close;
  const q = panel.querySelector('.help-search');
  q.oninput = () => (q.value.trim() ? showSearch(q.value.trim()) : showTopic(current || ctxFn()));
  panel.querySelector('.help-body').addEventListener('click', e => {
    const a = e.target.closest('[data-topic]');
    if (a) { e.preventDefault(); q.value = ''; showTopic(a.dataset.topic); }
  });
}

function showIndex() {
  current = null;
  const ctx = byId(ctxFn());
  const groups = [...new Set(TOPICS.map(t => t.group))];
  body(`<p class="help-lead">Neu hier? Lies die Themen einfach der Reihe nach – mit „Weiter“ unten kommst du von der Einrichtung bis zur Siegerehrung.</p>
    ${ctx && ctx.id !== 'start' ? `<a href="#" class="help-ctx" data-topic="${ctx.id}">Passend zu dieser Seite: <b>${esc(ctx.title)}</b> ›</a>` : ''}
    ${groups.map(g => `<h3 class="help-group">${esc(g)}</h3><ol class="help-toc" start="${TOPICS.findIndex(t => t.group === g) + 1}">
      ${TOPICS.filter(t => t.group === g).map(t => `<li><a href="#" data-topic="${t.id}">${esc(t.title)}</a></li>`).join('')}</ol>`).join('')}`);
}

function showTopic(id) {
  if (id === 'index') return showIndex();
  const i = TOPICS.findIndex(t => t.id === id); if (i < 0) return showIndex();
  const t = TOPICS[i], prev = TOPICS[i - 1], next = TOPICS[i + 1];
  current = id;
  body(`<nav class="help-crumb"><a href="#" data-topic="index">‹ Alle Themen</a><span>${i + 1} / ${TOPICS.length} · ${esc(t.group)}</span></nav>
    <h2 class="help-title">${esc(t.title)}</h2><div class="help-text">${t.html}</div>
    <div class="help-nav">${prev ? `<a href="#" data-topic="${prev.id}" class="help-prev">‹ ${esc(prev.title)}</a>` : '<span></span>'}
      ${next ? `<a href="#" data-topic="${next.id}" class="help-next">Weiter: ${esc(next.title)} ›</a>` : '<span class="mut">Fertig – viel Erfolg beim Turnier! 🎯</span>'}</div>`);
}

function showSearch(q) {
  const words = q.toLowerCase().split(/\s+/);
  const hits = TOPICS.map(t => {
    const text = (t.title + ' ' + plain(t.html)).toLowerCase();
    if (!words.every(w => text.includes(w))) return null;
    const pos = text.indexOf(words[0]), from = Math.max(0, pos - 50);
    return {t, snip: (from ? '… ' : '') + text.slice(from, pos + 90) + ' …', score: t.title.toLowerCase().includes(words[0]) ? 0 : 1};
  }).filter(Boolean).sort((a, b) => a.score - b.score);
  body(hits.length ? `<p class="mut">${hits.length} Treffer</p><ul class="help-hits">${hits.map(h =>
    `<li><a href="#" data-topic="${h.t.id}"><b>${esc(h.t.title)}</b><span>${esc(h.snip)}</span></a></li>`).join('')}</ul>`
    : `<p>Nichts gefunden. Andere Wörter versuchen oder <a href="#" data-topic="index">alle Themen</a> ansehen.</p>`);
}

function body(html) { const b = panel.querySelector('.help-body'); b.innerHTML = html; b.scrollTop = 0; }

function firstVisitHint(position) {
  try { if (localStorage.getItem('dart:help-seen')) return; } catch { return; }
  const tip = document.createElement('div');
  tip.className = 'help-tip' + (position === 'top' ? ' top' : '');
  tip.innerHTML = 'Neu hier? <b>Hier gibt’s die Anleitung</b> – Schritt für Schritt. <button type="button" aria-label="Hinweis schließen">✕</button>';
  tip.querySelector('button').onclick = e => { e.stopPropagation(); tip.remove(); try { localStorage.setItem('dart:help-seen', '1'); } catch { /* egal */ } };
  tip.onclick = () => open();
  document.body.appendChild(tip);
}
