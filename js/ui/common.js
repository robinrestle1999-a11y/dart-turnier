/* Kleine Helfer für alle Seiten */
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

export function toast(msg) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2800);
}

/**
 * Einfaches Dialogfenster. body: HTML. Buttons: [{label, value, primary, danger}].
 * onMount(el) kann Felder vorbelegen. Liefert {value, form} oder null (abgebrochen).
 * validate(form) darf einen Fehlertext liefern, dann bleibt der Dialog offen.
 */
export function modal({title, body, buttons = [{label: 'Abbrechen', value: null}, {label: 'OK', value: 'ok', primary: true}], onMount, validate}) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-back';
    wrap.innerHTML = `<form class="modal card stack" novalidate>
      <h2>${esc(title)}</h2><div class="modal-body">${body}</div><div class="err" data-err></div>
      <div class="row" style="justify-content:flex-end">${buttons.map((b, i) =>
        `<button type="${b.primary ? 'submit' : 'button'}" class="btn ${b.primary ? 'primary' : ''} ${b.danger ? 'danger' : ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div>
    </form>`;
    document.body.appendChild(wrap);
    const form = wrap.querySelector('form');
    const close = v => { wrap.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = e => { if (e.key === 'Escape') close(null); };
    document.addEventListener('keydown', onKey);
    const finish = b => {
      if (b.value !== null && validate) { const msg = validate(form, b.value); if (msg) { form.querySelector('[data-err]').textContent = msg; return; } }
      close(b.value === null ? null : {value: b.value, form});
    };
    form.querySelectorAll('button[data-i]').forEach(btn => { if (btn.type === 'button') btn.onclick = () => finish(buttons[+btn.dataset.i]); });
    form.onsubmit = e => { e.preventDefault(); finish(buttons.find(b => b.primary)); };
    wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(null); });
    if (onMount) onMount(form);
    const first = form.querySelector('input,select,textarea'); if (first) first.focus();
  });
}

export async function confirmDialog(title, text, okLabel = 'OK', danger = false) {
  const r = await modal({title, body: `<p>${esc(text)}</p>`, buttons: [{label: 'Abbrechen', value: null}, {label: okLabel, value: 'ok', primary: true, danger}]});
  return !!r;
}

export const fmtDate = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit', year: 'numeric'}) : '';

/** Baut eine absolute Adresse zu einer Seite der App (funktioniert auch in Unterordnern) */
export function appUrl(page, params = {}) {
  const u = new URL(page, location.href.replace(/[^/]*$/, ''));
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}

/** QR-Code als SVG (Bibliothek qrcode-generator wird bei Bedarf geladen) */
let qrLib = null;
export async function qrSvg(text, cell = 6) {
  if (!qrLib) {
    await new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
      s.onload = res; s.onerror = () => rej(new Error('QR-Bibliothek konnte nicht geladen werden.'));
      document.head.appendChild(s);
    });
    qrLib = window.qrcode;
  }
  const q = qrLib(0, 'M'); q.addData(text); q.make();
  return q.createSvgTag({cellSize: cell, margin: 2, scalable: true});
}
