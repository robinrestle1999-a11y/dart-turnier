/*
 * Verbindungsanzeige: zeigt deutlich, wenn der Server nicht erreichbar ist
 * und die Anzeige deshalb einen alten Stand zeigt.
 *  - prüft alle 15 s (und sofort bei offline/online-Ereignissen des Geräts)
 *  - nach Rückkehr der Verbindung: onBack() (z. B. alles neu laden)
 */
const PING_MS = 15000, TIMEOUT_MS = 8000;
const hhmm = d => d.toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'});

export function watchConnection({ping, onBack, variant = 'bar', hint = ''}) {
  let lastOk = new Date(), offlineSince = null, timer, bar;
  const show = () => {
    if (!bar) {
      bar = document.createElement('div');
      bar.className = `conn-bar ${variant}`; bar.setAttribute('role', 'status');
      document.body.appendChild(bar);
    }
    const mins = Math.floor((Date.now() - offlineSince) / 60000), h = typeof hint === 'function' ? hint() : hint;
    bar.innerHTML = `<b>⚠ Keine Verbindung${mins >= 1 ? ` seit ${mins} Min.` : ''}</b>
      <span>Angezeigt wird der Stand von ${hhmm(lastOk)} Uhr. Es wird automatisch weiter versucht.</span>${h ? `<span class="conn-hint">${h}</span>` : ''}`;
    document.documentElement.classList.add('is-offline');
  };
  const hide = () => { bar?.remove(); bar = null; document.documentElement.classList.remove('is-offline'); };

  async function check() {
    clearTimeout(timer);
    let ok = navigator.onLine !== false;
    if (ok) {
      try { await Promise.race([ping(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), TIMEOUT_MS))]); }
      catch { ok = false; }
    }
    if (ok) {
      const wasOff = !!offlineSince;
      lastOk = new Date(); offlineSince = null; hide();
      if (wasOff && onBack) { try { await onBack(); } catch { /* nächster Versuch */ } }
    } else {
      offlineSince ||= new Date(); show();
    }
    timer = setTimeout(check, offlineSince ? 5000 : PING_MS);
  }
  const vis = () => { if (!document.hidden) check(); };
  addEventListener('online', check);
  addEventListener('offline', check);
  document.addEventListener('visibilitychange', vis);
  timer = setTimeout(check, PING_MS);
  return {
    check, get offline() { return !!offlineSince; },
    stop() { clearTimeout(timer); removeEventListener('online', check); removeEventListener('offline', check); document.removeEventListener('visibilitychange', vis); hide(); },
  };
}
