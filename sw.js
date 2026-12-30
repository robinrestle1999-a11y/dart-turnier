/* Dart-Turnier – Service Worker
   Ziel: Der Counter startet auch bei Netzausfall (z. B. nach Neuladen).
   Eigene Dateien und die supabase-js-Bibliothek: „Netz zuerst, sonst Zwischenspeicher“.
   Anfragen an Supabase (Daten, Anmeldung) werden NIE zwischengespeichert. */
const CACHE = 'dart-v52';
const SHELL = [
  './', 'index.html', 'counter.html', 'admin.html', 'live.html', 'tv.html', 'training.html',
  'css/base.css', 'css/counter.css', 'css/live.css', 'css/halle.css', 'css/training.css', 'js/admin.js', 'js/admin/labels.js',
  'js/admin/players.js', 'js/admin/player-stats.js', 'js/admin/tournament.js', 'js/config.js', 'js/counter.js', 'js/db.js', 'js/engine/bracket.js',
  'js/engine/x01.js', 'js/engine/bot.js', 'js/training.js', 'js/training-stats.js', 'js/export-xlsx.js', 'js/live-data.js', 'js/live.js', 'js/notfall/app.js', 'js/notfall/package.js',
  'js/tv-draw.js', 'js/tv-walls.js', 'js/tv.js', 'js/ui/bracket-view.js', 'js/ui/common.js', 'js/ui/connection.js', 'js/ui/fullscreen.js',
  'js/ui/help-content.js', 'js/ui/help.js', 'js/ui/live-card.js', 'js/ui/match-summary.js', 'js/ui/screen-flow.js', 'js/ui/theme.js', 'manifest.webmanifest', 'fonts/inter-latin-400-normal.woff2',
  'fonts/inter-latin-600-normal.woff2', 'fonts/inter-latin-700-normal.woff2', 'fonts/space-grotesk-latin-600-normal.woff2', 'fonts/space-grotesk-latin-700-normal.woff2'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url);
  const own = u.origin === self.location.origin, lib = u.hostname === 'cdn.jsdelivr.net';
  if (!own && !lib) return;
  e.respondWith(fetch(r).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)); }
    return res;
  }).catch(() => caches.match(r, {ignoreSearch: own && r.mode === 'navigate'}).then(m => m || Response.error())));
});
