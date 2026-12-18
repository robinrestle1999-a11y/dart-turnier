/* =========================================================================
   Darstellung je Turnier: Farbpalette, eigene Vereinsfarbe, eigenes Logo.
   Gilt für Hallen-Bildschirm, Live-Ansicht und Counter (nicht für die Turnierleitung).
   ========================================================================= */
export const PALETTES = {
  klassik: {label: 'Klassik (Grün)', bg: '#0F1412', panel: '#18201D', panel2: '#202A26', line: '#2E3A35', ink: '#EEF3F0', mut: '#9AA9A2', brand: '#1F8A4C', accent: '#E8B931', ok: '#3DD68C', bad: '#E5484D'},
  rot: {label: 'FV Fulgenstadt (Schwarz-Rot-Weiß)', bg: '#0F1412', panel: '#18201D', panel2: '#202A26', line: '#2E3A35', ink: '#F4F6F5', mut: '#A3AFA9', brand: '#D3121C', accent: '#FFFFFF', ok: '#3DD68C', bad: '#FF4D4F'},
  blau: {label: 'Nachtblau', bg: '#0A111E', panel: '#121B2C', panel2: '#1A263D', line: '#2A3B5B', ink: '#EEF2FA', mut: '#9DABC6', brand: '#2F6FD6', accent: '#5CC8F5', ok: '#3DD68C', bad: '#FF5C6C'},
  gold: {label: 'Schwarz-Gold', bg: '#0B0B0B', panel: '#161616', panel2: '#202020', line: '#353535', ink: '#F5F1E8', mut: '#ABA397', brand: '#9C7A23', accent: '#E6C35C', ok: '#8FD18B', bad: '#E5484D'},
  pub: {label: 'Pub (Holz & Kupfer)', bg: '#15100C', panel: '#211913', panel2: '#2C2219', line: '#433426', ink: '#F6EDE2', mut: '#BAA994', brand: '#B5651D', accent: '#F0B65A', ok: '#7FD08A', bad: '#FF6B61'},
  hell: {label: 'Hell (Tageslicht)', light: true, bg: '#F2F4F3', panel: '#FFFFFF', panel2: '#E8EDEA', line: '#CDD6D1', ink: '#121C17', mut: '#55645D', brand: '#1C7F45', accent: '#A86A12', ok: '#16884A', bad: '#C8323A'},
};
export const DEFAULT_PALETTE = 'klassik';

const hex = h => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); return m ? m[1] : null; };
const rgb = h => { const x = parseInt(hex(h), 16); return [x >> 16, (x >> 8) & 255, x & 255]; };
const toHex = a => '#' + a.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
/** Mischung a→b, t = Anteil b */
export const mix = (a, b, t) => toHex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
const lum = h => { const [r, g, b] = rgb(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
/** Schrift auf einer Fläche: hell oder dunkel, je nachdem was besser lesbar ist */
export const inkOn = h => (lum(h) > .4 ? '#111111' : '#FFFFFF');

/** Fertige CSS-Variablen für ein Turnier-Theme ({palette, brand}) */
export function themeVars(theme = {}) {
  const p = PALETTES[theme.palette] || PALETTES[DEFAULT_PALETTE];
  const brand = hex(theme.brand) ? '#' + hex(theme.brand).toUpperCase() : p.brand;
  return {
    light: !!p.light,
    vars: {
      '--bg': p.bg, '--panel': p.panel, '--panel2': p.panel2, '--line': p.line, '--ink': p.ink, '--mut': p.mut,
      '--mut2': mix(p.mut, p.bg, .28), '--mut3': mix(p.mut, p.bg, .5),
      '--brand': brand, '--brand-ink': inkOn(brand), '--accent': p.accent, '--ok': p.ok, '--bad': p.bad,
    },
  };
}

/** Theme auf die Seite anwenden (idempotent) */
export function applyTheme(theme, root = document.documentElement) {
  const {light, vars} = themeVars(theme || {});
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.style.colorScheme = light ? 'light' : 'dark';
  root.classList.toggle('theme-light', light);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', vars['--bg']);
}

/** Eigenes Logo statt der Dartscheibe in allen .logo-Elementen anzeigen */
export function setLogo(dataUrl, root = document.documentElement) {
  if (!dataUrl) { root.classList.remove('has-logo'); root.style.removeProperty('--logo'); root.style.removeProperty('--logo-ar'); return; }
  root.style.setProperty('--logo', `url("${dataUrl}")`);
  root.classList.add('has-logo');
  const i = new Image();
  i.onload = () => root.style.setProperty('--logo-ar', String(Math.min(4, Math.max(.5, (i.naturalWidth || 1) / (i.naturalHeight || 1)))));
  i.src = dataUrl;
}

/** Theme + Logo aktuell halten: bei jeder Aktualisierung aufrufen; lädt das Logo nur, wenn es sich geändert hat */
export function themeKeeper(loadLogo) {
  let lastTheme = null, lastLogo;
  return async theme => {
    const key = JSON.stringify(theme || {});
    if (key !== lastTheme) { lastTheme = key; applyTheme(theme || {}); }
    const lv = (theme && theme.logo) || null;
    if (lv !== lastLogo) {
      lastLogo = lv;
      if (!lv) setLogo(null);
      else try { setLogo(await loadLogo()); } catch { lastLogo = undefined; }
    }
  };
}

/** Bilddatei verkleinern (max. Kantenlänge), als Data-URL (PNG mit Transparenz bzw. WebP) */
export async function shrinkImage(file, max = 320) {
  if (!/^image\//.test(file.type)) throw new Error('Bitte eine Bilddatei wählen (PNG, JPG, SVG oder WebP).');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Bild konnte nicht gelesen werden.')); i.src = url; });
    const w0 = img.naturalWidth || 512, h0 = img.naturalHeight || 512, f = Math.min(1, max / Math.max(w0, h0));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w0 * f)); c.height = Math.max(1, Math.round(h0 * f));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    let out = c.toDataURL('image/webp', .9);
    if (!out.startsWith('data:image/webp')) out = c.toDataURL('image/png');
    if (out.length > 380000) throw new Error('Das Logo ist zu groß – bitte ein einfacheres Bild wählen.');
    return out;
  } finally { URL.revokeObjectURL(url); }
}
