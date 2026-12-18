/*
 * Notbetrieb – läuft komplett ohne Server, als einzelne HTML-Datei (per Doppelklick öffnen).
 * Diese Funktion wird als Quelltext in das Notfallpaket kopiert (siehe package.js) – sie darf
 * daher nichts von außen benutzen (keine imports, keine globalen Hilfsfunktionen der App).
 *
 * Regeln für den Turnierbaum = dieselben wie in der Datenbank (_try_resolve, _place, _forward,
 * _finish, _assign_boards in supabase/migrations).
 */
export function NOTFALL_APP(SNAP) {
  'use strict';
  const KEY = 'dart-notfall:' + SNAP.tournament.id;
  const HALL = location.hash === '#halle';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const hhmm = iso => new Date(iso).toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'});
  const dt = iso => new Date(iso).toLocaleString('de-DE', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'});
  const app = document.getElementById('app');

  /* ---------- Zustand: Paketstand oder gespeicherter Notbetrieb-Stand ---------- */
  const fresh = () => ({
    snapshotAt: SNAP.createdAt, startedAt: new Date().toISOString(),
    matches: SNAP.matches.map(m => ({...m})), boards: SNAP.boards.map(b => ({...b})), results: [],
  });
  let S;
  try { S = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { S = null; }
  if (S && S.snapshotAt !== SNAP.createdAt) {
    // anderer Paketstand gespeichert: nur übernehmen, wenn er neuer ist und Ergebnisse hat
    if (!(S.results && S.results.length && new Date(S.snapshotAt) >= new Date(SNAP.createdAt))) S = null;
  }
  if (!S) S = fresh();
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
  /** Speichern mit laufender Nummer: ein zweites Fenster kann so nie einen neueren Stand überschreiben.
      Die Hallenansicht speichert nie (sie liest nur). */
  const save = () => {
    if (HALL) return true;
    const cur = read();
    if (cur && cur.snapshotAt === S.snapshotAt && (cur.rev || 0) > (S.rev || 0)) {
      S = cur; render();
      alert('Der Notbetrieb ist noch in einem anderen Fenster offen und dort weiter. Dieses Fenster zeigt jetzt den neuesten Stand – bitte nur in einem Fenster eintragen.');
      return false;
    }
    S.rev = (S.rev || 0) + 1;
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* Speicher voll: Export geht trotzdem */ }
    return true;
  };

  const T = SNAP.tournament;
  const ent = Object.fromEntries(SNAP.entries.map(e => [e.id, e]));
  const rnd = Object.fromEntries(SNAP.rounds.map(r => [r.id, r]));
  const byKey = k => S.matches.find(m => m.key === k);
  const name = id => id ? (ent[id] || {}).name || '?' : 'Freilos';
  const boardNo = id => (S.boards.find(b => b.id === id) || {}).number;
  const fmt = m => {
    const r = rnd[m.round_id] || {}, sets = m.sets_to_win ?? r.sets_to_win ?? 0, legs = m.legs_to_win ?? r.legs_to_win ?? 2;
    return {sets, legs, need: sets > 0 ? sets : legs, label: sets > 0 ? `Best of ${2 * sets - 1} Sets (je Best of ${2 * legs - 1} Legs)` : `Best of ${2 * legs - 1} Legs`};
  };
  /** Platzhalter für noch offene Plätze, z. B. „Sieger WB 2·3“ */
  const label = key => {
    const x = /^(W|L|GF|P3)(\d+)-(\d+)$/.exec(key || '');
    if (!x) return key;
    if (x[1] === 'GF') return x[2] === '1' ? 'Grand Final' : 'Entscheidung';
    if (x[1] === 'P3') return 'Platz 3';
    return `${x[1] === 'W' ? 'WB' : 'LB'} ${x[2]}·${x[3]}`;
  };
  const hint = (m, side) => {
    const src = S.matches.find(x => x.winner_to_key === m.key && x.winner_to_slot === side);
    if (src) return 'Sieger ' + label(src.key);
    const l = S.matches.find(x => x.loser_to_key === m.key && x.loser_to_slot === side);
    return l ? 'Verlierer ' + label(l.key) : 'offen';
  };
  const slotName = (m, side) => m['entry_' + side] ? name(m['entry_' + side]) : m['bye_' + side] ? 'Freilos' : hint(m, side);

  /* ---------- Turnierbaum fortschreiben (wie in der Datenbank) ---------- */
  function tryResolve(m) {
    if (m.status !== 'pending') return;
    if (!((m.entry_a || m.bye_a) && (m.entry_b || m.bye_b))) return;
    if (m.bye_a || m.bye_b) {
      const w = m.bye_a ? m.entry_b : m.entry_a;
      Object.assign(m, {status: 'bye', winner: w || null, loser: null, result_source: 'bye'});
      forward(m, w || null, null);
    } else m.status = 'ready';
  }
  function place(key, slot, entry) {
    if (!key) return;
    const m = byKey(key); if (!m) return;
    m['entry_' + slot] = entry; m['bye_' + slot] = !entry;
    tryResolve(m);
  }
  function forward(m, w, l) {
    if (m.reset_key) {
      const r = byKey(m.reset_key);
      if (r) { if (w && w === m.entry_b) Object.assign(r, {entry_a: m.entry_a, entry_b: m.entry_b, status: 'ready'}); else r.status = 'skipped'; }
      return;
    }
    place(m.winner_to_key, m.winner_to_slot, w);
    if (m.loser_to_key) place(m.loser_to_key, m.loser_to_slot, l);
  }
  const sched = m => (rnd[m.round_id] || {}).sched ?? 0;
  function assignBoards() {
    for (const b of [...S.boards].filter(b => b.active).sort((a, b) => a.number - b.number)) {
      if (S.matches.some(m => m.board_id === b.id && ['queued', 'live'].includes(m.status))) continue;
      const next = S.matches.filter(m => m.status === 'ready' && !m.board_id && !m.hold).sort((a, b) => sched(a) - sched(b) || a.position - b.position)[0];
      if (!next) break;
      Object.assign(next, {status: 'queued', board_id: b.id});
    }
  }
  function finish(m, side, sa, sb, la, lb, walkover) {
    const w = m['entry_' + side], l = m['entry_' + (side === 'a' ? 'b' : 'a')];
    Object.assign(m, {status: 'done', winner: w, loser: l, sets_a: sa, sets_b: sb, legs_total_a: la, legs_total_b: lb,
      result_source: walkover ? 'walkover' : 'admin', board_id: null});
    S.results = S.results.filter(r => r.key !== m.key);
    S.results.push({key: m.key, match_id: m.id, entry_a: m.entry_a, entry_b: m.entry_b, winner_side: side,
      sets_a: sa, sets_b: sb, legs_a: la, legs_b: lb, walkover: !!walkover, at: new Date().toISOString()});
    forward(m, w, l);
    assignBoards();
    if (save()) render();
  }

  /* ---------- Ansichten ---------- */
  const open = () => S.matches.filter(m => ['queued', 'live'].includes(m.status) && m.board_id);
  const waiting = () => S.matches.filter(m => m.status === 'ready' && !m.board_id).sort((a, b) => sched(a) - sched(b) || a.position - b.position);
  const doneOffline = () => [...S.results].reverse();
  const finished = () => !S.matches.some(m => !['done', 'bye', 'skipped'].includes(m.status));
  let tab = 'scheiben';

  function render() {
    if (HALL) return renderHall();
    const tabs = [['scheiben', 'Scheiben'], ['warte', `Warteschlange (${waiting().length})`], ['baum', 'Turnierbaum'], ['sichern', 'Sichern & zurückspielen']];
    app.innerHTML = `
      <header class="nh"><div><b>${esc(T.name)}</b><span class="nb-badge">NOTBETRIEB</span></div>
        <div class="mut">Stand aus der App: ${dt(S.snapshotAt)} · seitdem ${S.results.length} Ergebnis${S.results.length === 1 ? '' : 'se'} im Notbetrieb</div>
        <div class="row"><button class="btn" id="hall">Hallenansicht öffnen</button><button class="btn primary" id="saveRes">Ergebnisse sichern (Datei)</button></div></header>
      <nav class="ntabs">${tabs.map(([k, l]) => `<button class="${k === tab ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</nav>
      <main id="sec"></main>`;
    app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); });
    app.querySelector('#hall').onclick = () => { const w = window.open(location.href.split('#')[0] + '#halle', 'halle'); if (!w) alert('Bitte Pop-ups für diese Datei erlauben – oder die Datei ein zweites Mal öffnen und an die Adresse #halle anhängen.'); };
    app.querySelector('#saveRes').onclick = exportResults;
    const sec = app.querySelector('#sec');
    if (tab === 'scheiben') secBoards(sec);
    else if (tab === 'warte') secWaiting(sec);
    else if (tab === 'baum') secTree(sec);
    else secSave(sec);
  }

  const pair = m => `<b>${esc(slotName(m, 'a'))}</b> <span class="mut">gegen</span> <b>${esc(slotName(m, 'b'))}</b>`;

  function secBoards(sec) {
    sec.innerHTML = `<p class="mut">So geht's: Spieler zählen mit eigenen Geräten, einer Scorer-App oder auf Papier und melden das Ergebnis hier. Danach rücken Sieger und Verlierer automatisch weiter, und die Scheibe bekommt das nächste Spiel.</p>
      <div class="grid">${[...S.boards].sort((a, b) => a.number - b.number).map(b => {
        const m = S.matches.find(x => x.board_id === b.id && ['queued', 'live'].includes(x.status));
        return `<div class="card ${m ? 'busy' : ''} ${b.active ? '' : 'off'}"><div class="row"><span class="bno">${b.number}</span><b>Scheibe ${b.number}</b>${b.name ? `<span class="mut">${esc(b.name)}</span>` : ''}
          <span class="sp"></span><button class="btn small ghost" data-toggle="${b.id}">${b.active ? 'Deaktivieren' : 'Aktivieren'}</button></div>
          ${m ? `<div class="pair">${pair(m)}</div><div class="mut small">${esc((rnd[m.round_id] || {}).name || '')} · ${fmt(m).label}</div>
            <div class="row"><button class="btn primary" data-res="${m.id}">Ergebnis eintragen</button><button class="btn ghost" data-off="${m.id}">Von Scheibe nehmen</button></div>`
          : `<div class="mut">${b.active ? (waiting().length ? 'frei' : 'kein wartendes Spiel') : 'deaktiviert'}</div>`}</div>`;
      }).join('')}</div>
      ${finished() ? '<div class="card win">🏆 Alle Spiele sind gespielt. Bitte „Ergebnisse sichern“ und später in der App zurückspielen.</div>' : ''}
      ${doneOffline().length ? `<h3>Im Notbetrieb eingetragen</h3><table>${doneOffline().slice(0, 12).map(r => { const m = byKey(r.key); return `<tr><td class="mut">${hhmm(r.at)}</td><td>${esc(label(r.key))}</td>
        <td><b>${esc(name(r.winner_side === 'a' ? r.entry_a : r.entry_b))}</b> gewinnt gegen ${esc(name(r.winner_side === 'a' ? r.entry_b : r.entry_a))}</td>
        <td>${score(m)}${r.walkover ? ' · kampflos' : ''}</td></tr>`; }).join('')}</table>` : ''}`;
    sec.querySelectorAll('[data-res]').forEach(b => b.onclick = () => resultDialog(S.matches.find(m => m.id === b.dataset.res)));
    sec.querySelectorAll('[data-off]').forEach(b => b.onclick = () => {
      const m = S.matches.find(x => x.id === b.dataset.off);
      Object.assign(m, {status: 'ready', board_id: null, hold: true}); assignBoards(); delete m.hold; save(); render();
    });
    sec.querySelectorAll('[data-toggle]').forEach(b => b.onclick = () => {
      const bo = S.boards.find(x => x.id === b.dataset.toggle); bo.active = !bo.active;
      if (!bo.active) S.matches.filter(m => m.board_id === bo.id && m.status === 'queued').forEach(m => Object.assign(m, {status: 'ready', board_id: null}));
      assignBoards(); save(); render();
    });
  }
  /** Ergebnis aus Sicht des Siegers, z. B. „2:1 Legs“ */
  const score = m => {
    if (!m) return '';
    const sets = fmt(m).sets > 0, a = sets ? m.sets_a : m.legs_total_a, b = sets ? m.sets_b : m.legs_total_b;
    const [w, l] = m.winner && m.winner === m.entry_b ? [b, a] : [a, b];
    return `${w}:${l} ${sets ? 'Sets' : 'Legs'}`;
  };

  function secWaiting(sec) {
    const w = waiting();
    sec.innerHTML = w.length ? `<table>${w.map((m, i) => `<tr><td class="mut">${i + 1}.</td><td>${pair(m)}<div class="mut small">${esc((rnd[m.round_id] || {}).name || '')}</div></td>
      <td><select data-board="${m.id}"><option value="">Scheibe …</option>${S.boards.filter(b => b.active && !S.matches.some(x => x.board_id === b.id && ['queued', 'live'].includes(x.status))).map(b => `<option value="${b.id}">Scheibe ${b.number}</option>`).join('')}</select></td>
      <td><button class="btn small" data-res="${m.id}">Ergebnis</button></td></tr>`).join('')}</table>`
      : '<p class="mut">Keine wartenden Spiele.</p>';
    sec.querySelectorAll('[data-board]').forEach(s => s.onchange = () => {
      if (!s.value) return; Object.assign(S.matches.find(m => m.id === s.dataset.board), {status: 'queued', board_id: s.value}); save(); render();
    });
    sec.querySelectorAll('[data-res]').forEach(b => b.onclick = () => resultDialog(S.matches.find(m => m.id === b.dataset.res)));
  }

  function secTree(sec) {
    const rounds = [...SNAP.rounds].sort((a, b) => a.sort - b.sort);
    sec.innerHTML = rounds.map(r => {
      const ms = S.matches.filter(m => m.round_id === r.id && m.status !== 'bye' && m.status !== 'skipped').sort((a, b) => a.position - b.position);
      if (!ms.length) return '';
      return `<h3>${esc(r.name)} <span class="mut small">${fmt(ms[0]).label}</span></h3><div class="tree">${ms.map(m => {
        const done = m.status === 'done';
        const row = s => `<div class="tr ${done ? (m.winner && m.winner === m['entry_' + s] ? 'w' : 'l') : ''}"><span>${esc(slotName(m, s))}</span><b>${done ? (fmt(m).sets > 0 ? m['sets_' + s] : m['legs_total_' + s]) : ''}</b></div>`;
        const st = done ? '✓' : ['queued', 'live'].includes(m.status) ? `Scheibe ${boardNo(m.board_id)}` : m.status === 'ready' ? 'wartet' : '';
        return `<div class="tm st-${m.status}"><div class="mut small">${esc(label(m.key))}<span class="sp"></span>${st}</div>${row('a')}${row('b')}
          ${done ? `<button class="link small" data-fix="${m.id}">korrigieren</button>` : ''}</div>`;
      }).join('')}</div>`;
    }).join('');
    sec.querySelectorAll('[data-fix]').forEach(b => b.onclick = () => fixDialog(S.matches.find(m => m.id === b.dataset.fix)));
  }

  function secSave(sec) {
    sec.innerHTML = `<div class="card"><h3>1. Regelmäßig sichern</h3>
      <p>Alle Eingaben werden in diesem Browser gespeichert – auch nach einem Neustart sind sie noch da. Zur Sicherheit trotzdem ab und zu <b>„Ergebnisse sichern“</b>: Das speichert eine kleine Datei in den Downloads.</p></div>
      <div class="card"><h3>2. Zurück in die App, sobald das Netz wieder da ist</h3>
      <ol><li>Turnierleitung öffnen → Turnier → Reiter <b>„Notfall & Export“</b></li>
      <li><b>„Ergebnisse aus Notbetrieb übernehmen“</b> → die gesicherte Datei wählen</li>
      <li>Die App trägt alle hier gemeldeten Ergebnisse ein und zeigt, falls etwas nicht passt.</li></ol>
      <p class="mut small">Statistiken (Average, 180er) gibt es für Spiele im Notbetrieb nicht – nur das Ergebnis.</p></div>
      <div class="card"><h3>Notbetrieb zurücksetzen</h3><p class="mut">Verwirft alle hier eingetragenen Ergebnisse und beginnt wieder mit dem Stand aus der App (${dt(SNAP.createdAt)}).</p>
      <button class="btn danger" id="reset">Zurücksetzen</button></div>`;
    sec.querySelector('#reset').onclick = () => { if (confirm('Wirklich alle Ergebnisse aus dem Notbetrieb verwerfen?')) { const rev = (read() || {}).rev || 0; S = fresh(); S.rev = rev; save(); render(); } };
  }

  /* ---------- Dialoge ---------- */
  function dialog(html, onOk) {
    const d = document.createElement('div'); d.className = 'modal';
    d.innerHTML = `<form class="card">${html}<div class="row end"><button type="button" class="btn ghost" data-x>Abbrechen</button><button class="btn primary">Speichern</button></div><p class="err"></p></form>`;
    document.body.appendChild(d);
    const f = d.querySelector('form');
    d.querySelector('[data-x]').onclick = () => d.remove();
    f.onsubmit = e => { e.preventDefault(); const err = onOk(f); if (err) f.querySelector('.err').textContent = err; else d.remove(); };
    return f;
  }
  function resultDialog(m) {
    const f0 = fmt(m), unit = f0.sets > 0 ? 'Sets' : 'Legs', opts = n => Array.from({length: n}, (_, i) => `<option>${i}</option>`).join('');
    dialog(`<h3>Ergebnis: ${esc((rnd[m.round_id] || {}).name || '')}</h3><p class="mut small">${f0.label} – der Sieger braucht ${f0.need} ${unit}.</p>
      <label class="pick"><input type="radio" name="w" value="a" required> <b>${esc(name(m.entry_a))}</b> gewinnt</label>
      <label class="pick"><input type="radio" name="w" value="b" required> <b>${esc(name(m.entry_b))}</b> gewinnt</label>
      <label>${unit} des Verlierers <select name="l">${opts(f0.need)}</select></label>
      <label class="pick"><input type="checkbox" name="wo"> Kampflos (Aufgabe / nicht angetreten)</label>`, f => {
      const side = f.w.value; if (!side) return 'Bitte den Sieger wählen.';
      const lose = +f.l.value, win = f0.need;
      const [a, b] = side === 'a' ? [win, lose] : [lose, win];
      if (f0.sets > 0) finish(m, side, a, b, 0, 0, f.wo.checked); else finish(m, side, 0, 0, a, b, f.wo.checked);
      return null;
    });
  }
  /** Ergebnis korrigieren – nur solange die Folgespiele noch nicht gespielt sind */
  function fixDialog(m) {
    const next = [m.winner_to_key, m.loser_to_key, m.reset_key].filter(Boolean).map(byKey).filter(Boolean);
    if (next.some(n => n.status === 'done')) return alert('Ein Folgespiel ist schon beendet – erst dieses korrigieren.');
    if (!confirm(`${label(m.key)} wieder öffnen und neu eintragen?`)) return;
    const clear = (key, slot) => { const n = byKey(key); if (!n) return; Object.assign(n, {['entry_' + slot]: null, ['bye_' + slot]: false, status: 'pending', board_id: null}); };
    if (m.reset_key) { const r = byKey(m.reset_key); if (r) Object.assign(r, {status: 'pending', entry_a: null, entry_b: null}); }
    else { clear(m.winner_to_key, m.winner_to_slot); if (m.loser_to_key) clear(m.loser_to_key, m.loser_to_slot); }
    Object.assign(m, {status: 'ready', winner: null, loser: null, board_id: null});
    S.results = S.results.filter(r => r.key !== m.key);
    save(); render(); resultDialog(m);
  }

  function exportResults() {
    const data = {type: 'dart-notfall-ergebnisse', version: 1, tournament_id: T.id, code: T.code, name: T.name,
      snapshotAt: S.snapshotAt, exportedAt: new Date().toISOString(), results: S.results};
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], {type: 'application/json'}));
    a.download = `Notbetrieb-Ergebnisse ${T.code} ${new Date().toTimeString().slice(0, 5).replace(':', '-')}.json`;
    document.body.appendChild(a); a.click(); a.remove();
  }

  /* ---------- Hallenansicht (zweites Fenster, z. B. per HDMI am TV) ---------- */
  function renderHall() {
    document.body.classList.add('hall');
    const recent = S.matches.filter(m => m.status === 'done').length ? doneOffline().slice(0, 5) : [];
    app.innerHTML = `<header class="hh"><b>${esc(T.name)}</b><span class="clock">${new Date().toTimeString().slice(0, 5)}</span></header>
      <div class="hmain"><section><h2>An die Scheibe</h2>${open().sort((a, b) => boardNo(a.board_id) - boardNo(b.board_id)).map(m =>
        `<div class="hcall"><span class="bno">${boardNo(m.board_id)}</span><div><b>${esc(slotName(m, 'a'))}</b><b>${esc(slotName(m, 'b'))}</b></div></div>`).join('') || '<p class="mut">–</p>'}</section>
      <section><h2>Gleich dran</h2>${waiting().slice(0, 6).map(m => `<div class="hnext"><b>${esc(slotName(m, 'a'))}</b><b>${esc(slotName(m, 'b'))}</b></div>`).join('') || '<p class="mut">–</p>'}
      ${recent.length ? `<h2 style="margin-top:4vh">Letzte Ergebnisse</h2>${recent.map(r => `<div class="hres"><b>${esc(name(r.winner_side === 'a' ? r.entry_a : r.entry_b))}</b> <span>${score(byKey(r.key))}</span> <span class="mut">${esc(name(r.winner_side === 'a' ? r.entry_b : r.entry_a))}</span></div>`).join('')}` : ''}</section></div>`;
  }
  if (HALL) {
    // Hallenfenster folgt dem Hauptfenster (gleicher Speicher)
    addEventListener('storage', e => { if (e.key === KEY) { try { S = JSON.parse(e.newValue); } catch { /* egal */ } render(); } });
    setInterval(() => { try { S = JSON.parse(localStorage.getItem(KEY)) || S; } catch { /* egal */ } render(); }, 5000);
    document.addEventListener('dblclick', () => document.documentElement.requestFullscreen?.());
  }

  if (!HALL) { assignBoards(); save(); }
  render();
}
