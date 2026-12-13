/*
 * Vollbild für Hallen-Bildschirm, Counter und Live-Ansicht.
 *
 * Browser erlauben Vollbild nur nach einer Bedienung (Tipp, Klick, Taste).
 * Deshalb: Der erste Tipp/Klick/Tastendruck auf der Seite schaltet in den Vollbildmodus.
 * Zusätzlich gibt es einen kleinen Knopf "Vollbild" (ein-/ausschalten).
 * iPhone kennt keinen Vollbildmodus für Webseiten – dort erklärt der Knopf
 * "Zum Home-Bildschirm"; von dort geöffnet läuft die Seite ohne Browserleisten.
 * Als App geöffnet (Startbildschirm) ist die Seite bereits randlos – dann bleibt alles aus.
 */
const doc = document;
const el = doc.documentElement;

export const isStandalone = () =>
  matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isFull = () => !!(doc.fullscreenElement || doc.webkitFullscreenElement);
const canFull = () => !!(el.requestFullscreen || el.webkitRequestFullscreen) && (doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled ?? true);
const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export async function enterFullscreen() {
  if (isFull()) return true;
  try {
    if (el.requestFullscreen) await el.requestFullscreen({navigationUI: 'hide'});
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    return true;
  } catch { return false; }
}
export async function exitFullscreen() {
  try { if (doc.exitFullscreen) await doc.exitFullscreen(); else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen(); } catch { /* egal */ }
}

/** Merkt sich die zuletzt genutzte Ansicht, damit das Startbildschirm-Symbol direkt dorthin führt. */
export function rememberPage() {
  try { localStorage.setItem('dart:last-page', location.pathname.replace(/^\//, '') + location.search); } catch { /* privat */ }
}

/**
 * opts.auto: erster Tipp/Klick/Taste schaltet Vollbild ein (Standard: an)
 * opts.keys: Tasten (z. B. Fernbedienung OK) zählen auch (Standard: an)
 * opts.hideIdle: Knopf blendet sich nach x ms ohne Bewegung aus (für den TV)
 */
export function setupFullscreen({auto = true, keys = true, hideIdle = 0, position = 'bottom'} = {}) {
  rememberPage();
  if (isStandalone()) { el.classList.add('is-app'); return; }

  const btn = doc.createElement('button');
  btn.type = 'button'; btn.className = 'fs-btn' + (position === 'top' ? ' top' : ''); btn.setAttribute('aria-label', 'Vollbild');
  doc.body.appendChild(btn);
  const label = () => { btn.innerHTML = isFull() ? '<span>✕</span><em>Vollbild aus</em>' : '<span>⛶</span><em>Vollbild</em>'; el.classList.toggle('is-full', isFull()); };
  label();
  doc.addEventListener('fullscreenchange', label);
  doc.addEventListener('webkitfullscreenchange', label);

  btn.addEventListener('click', e => {
    e.stopPropagation();
    if (isFull()) { manualOff = true; exitFullscreen(); return; }
    if (canFull()) enterFullscreen(); else homeScreenHint();
  });

  // Erster Tipp irgendwo → Vollbild. Wer Vollbild selbst verlässt, wird nicht erneut hineingezwungen.
  let manualOff = false, wasFull = false;
  if (auto && canFull()) {
    const go = e => {
      if (manualOff || isFull() || e.target === btn || btn.contains(e.target)) return;
      if (e.type === 'keydown' && ['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
      enterFullscreen();
    };
    doc.addEventListener('pointerdown', go, true);
    if (keys) doc.addEventListener('keydown', go, true);
    doc.addEventListener('fullscreenchange', () => { if (!isFull() && wasFull) manualOff = true; wasFull = isFull(); });
  }

  if (hideIdle) {
    let t;
    const wake = () => { btn.classList.remove('hide'); el.classList.remove('idle'); clearTimeout(t); t = setTimeout(() => { btn.classList.add('hide'); el.classList.add('idle'); }, hideIdle); };
    ['pointermove', 'pointerdown', 'keydown'].forEach(ev => doc.addEventListener(ev, wake, true));
    wake();
  }
}

function homeScreenHint() {
  const how = isIos()
    ? 'Unten auf <b>Teilen</b> <span style="font-size:1.2em">⎙</span> tippen → <b>„Zum Home-Bildschirm“</b> → Hinzufügen.'
    : 'Im Browser-Menü <b>⋮</b> → <b>„Zum Startbildschirm hinzufügen“</b> bzw. <b>„App installieren“</b>.';
  const d = doc.createElement('div');
  d.className = 'fs-hint';
  d.innerHTML = `<div class="card stack">
    <h3 style="margin:0">Vollbild auf diesem Gerät</h3>
    <p>Dieser Browser erlaubt für Webseiten keinen Vollbildmodus. So geht es trotzdem:</p>
    <p>${how}</p>
    <p class="small mut">Danach die Ansicht über das neue Symbol auf dem Startbildschirm öffnen – sie läuft dann ohne Adressleiste und öffnet direkt diese Ansicht.</p>
    <button class="btn primary" type="button">Verstanden</button></div>`;
  d.querySelector('button').onclick = () => d.remove();
  d.onclick = e => { if (e.target === d) d.remove(); };
  doc.body.appendChild(d);
}
