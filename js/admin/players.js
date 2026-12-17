/* Spielerdatenbank
   * gemeinsam (tournament_id leer): für alle Turniere auswählbar, pflegen nur Gesamt-Admins
   * privat (tournament_id gesetzt): von einer Turnierleitung angelegt, nur in diesem Turnier sichtbar;
     ein Admin kann ihn in die gemeinsame Datenbank übernehmen
   * Geburtsjahr und Notizen sehen und pflegen nur Gesamt-Admins */
import {esc, toast, modal, confirmDialog} from '../ui/common.js';
import {errText} from '../db.js';

export function playerLabel(p) { return p.nickname ? `${p.name} „${p.nickname}“` : p.name; }

/** Dialog „Spieler anlegen/bearbeiten“. Liefert den gespeicherten Spieler oder null. */
export async function editPlayer(db, p = {}, {admin = false, details = null} = {}) {
  const privateTo = p.tournament_id || null;
  const r = await modal({
    title: p.id ? 'Spieler bearbeiten' : 'Neuer Spieler',
    body: `<div class="form2">
      <label>Name<input name="name" required></label>
      <label>Spielername / Spitzname<input name="nickname" placeholder="optional"></label>
      <label class="full">Walk-on-Song<input name="walkon_song" placeholder="z. B. Sweet Caroline"></label>
      ${admin ? `<label>Geburtsjahr<input name="birth_year" type="number" min="1920" max="2025" placeholder="optional"></label>
        <label>Notiz (nur Admins)<input name="notes"></label>` : ''}
    </div>
    ${admin && privateTo ? `<label class="check" style="margin-top:10px"><input type="checkbox" name="shared" ${p.id ? '' : 'checked'}> In die gemeinsame Spielerdatenbank aufnehmen</label>` : ''}
    ${!admin ? `<p class="small mut">Der Spieler wird nur für dieses Turnier angelegt. Ein Admin kann ihn später in die gemeinsame Spielerdatenbank übernehmen.</p>` : ''}`,
    buttons: [{label: 'Abbrechen', value: null}, {label: 'Speichern', value: 'ok', primary: true}],
    onMount: f => {
      for (const k of ['name', 'nickname', 'walkon_song']) f[k].value = p[k] ?? '';
      if (admin && details) { f.birth_year.value = details.birth_year ?? ''; f.notes.value = details.notes ?? ''; }
    },
    validate: f => f.name.value.trim() ? '' : 'Bitte einen Namen eingeben.',
  });
  if (!r) return null;
  const f = r.form;
  try {
    const shared = admin && (privateTo ? f.shared.checked : !p.tournament_id);
    const saved = await db.savePlayer({...p, name: f.name.value.trim(), nickname: f.nickname.value.trim(), walkon_song: f.walkon_song.value.trim(),
      tournament_id: shared ? null : privateTo});
    if (admin && (f.birth_year.value || f.notes.value.trim() || details)) {
      await db.savePlayerDetails(saved.id, {birth_year: f.birth_year.value ? +f.birth_year.value : null, notes: f.notes.value.trim()});
    }
    return saved;
  } catch (e) { toast(errText(e)); return null; }
}

/** Spielerdatenbank (nur Gesamt-Admins) */
export async function renderPlayers(main, {db}) {
  let players, details, tournaments;
  const load = async () => {
    [players, details, tournaments] = await Promise.all([db.listPlayers(), db.listPlayerDetails(), db.listTournaments()]);
  };
  await load();
  let q = '', filter = 'shared';
  const tname = id => (tournaments.find(t => t.id === id) || {}).name || 'gelöschtes Turnier';
  const det = id => details.find(d => d.player_id === id) || null;
  const draw = () => {
    const priv = players.filter(p => p.tournament_id);
    const list = players.filter(p => (filter === 'shared' ? !p.tournament_id && !p.archived : filter === 'private' ? p.tournament_id : !p.tournament_id && p.archived)
      && (!q || (p.name + ' ' + (p.nickname || '')).toLowerCase().includes(q)));
    main.innerHTML = `<div class="row" style="margin-bottom:16px"><h1 style="margin:0">Spieler</h1><span class="mut">${players.filter(p => !p.tournament_id && !p.archived).length}</span>
        <div class="spacer"></div><button class="btn primary" id="add">+ Spieler</button></div>
      <div class="card stack">
        <div class="row"><input id="q" placeholder="Suchen …" value="${esc(q)}" style="flex:1;min-width:180px"></div>
        <nav class="seg">
          <button class="${filter === 'shared' ? 'on' : ''}" data-f="shared">Gemeinsame Datenbank</button>
          <button class="${filter === 'private' ? 'on' : ''}" data-f="private">Nur in einem Turnier (${priv.length})</button>
          <button class="${filter === 'archived' ? 'on' : ''}" data-f="archived">Archiviert</button>
        </nav>
        ${list.length ? `<table class="tbl"><thead><tr><th>Name</th><th>Spielername</th><th class="hide-sm">${filter === 'private' ? 'Turnier' : 'Jahrgang'}</th><th class="hide-sm">Walk-on-Song</th><th></th></tr></thead><tbody>
          ${list.map(p => `<tr><td><b>${esc(p.name)}</b></td><td>${esc(p.nickname || '')}</td>
            <td class="hide-sm">${filter === 'private' ? esc(tname(p.tournament_id)) : (det(p.id)?.birth_year || '')}</td><td class="hide-sm">${esc(p.walkon_song || '')}</td>
            <td class="act"><div class="row" style="justify-content:flex-end"><button class="btn ghost small" data-edit="${p.id}">Bearbeiten</button>
            ${p.tournament_id ? `<button class="btn small" data-share="${p.id}">Übernehmen</button>`
              : `<button class="btn ghost small" data-arch="${p.id}">${p.archived ? 'Zurückholen' : 'Archivieren'}</button>`}</div></td></tr>`).join('')}
          </tbody></table>` : `<p class="mut">${q ? 'Kein Treffer.' : filter === 'private' ? 'Keine Spieler, die nur in einem Turnier angelegt wurden.' : 'Keine Spieler.'}</p>`}
        <p class="small mut">${filter === 'private'
          ? 'Diese Spieler hat eine Turnierleitung für ihr Turnier angelegt. „Übernehmen“ macht sie für alle Turniere auswählbar. Prüfe vorher, ob es den Spieler schon gibt.'
          : 'Gemeinsame Spieler sind in allen Turnieren auswählbar. Turnierleitungen sehen nur Name, Spielername und Walk-on-Song.'}</p>
      </div>`;
    const qi = main.querySelector('#q');
    qi.oninput = () => { q = qi.value.trim().toLowerCase(); const pos = qi.selectionStart; draw(); const n = main.querySelector('#q'); n.focus(); n.setSelectionRange(pos, pos); };
    main.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filter = b.dataset.f; draw(); });
    main.querySelector('#add').onclick = async () => { const p = await editPlayer(db, {}, {admin: true}); if (p) { await load(); toast('Spieler angelegt'); draw(); } };
    main.querySelectorAll('[data-edit]').forEach(b => b.onclick = async () => {
      const p = await editPlayer(db, players.find(x => x.id === b.dataset.edit), {admin: true, details: det(b.dataset.edit)}); if (p) { await load(); draw(); }
    });
    main.querySelectorAll('[data-share]').forEach(b => b.onclick = async () => {
      const p = players.find(x => x.id === b.dataset.share);
      if (!await confirmDialog('In gemeinsame Datenbank übernehmen', `${p.name} wird für alle Turniere auswählbar.`, 'Übernehmen')) return;
      try { await db.savePlayer({...p, tournament_id: null}); await load(); toast('Übernommen'); draw(); } catch (e) { toast(errText(e)); }
    });
    main.querySelectorAll('[data-arch]').forEach(b => b.onclick = async () => {
      const p = players.find(x => x.id === b.dataset.arch);
      if (!p.archived && !await confirmDialog('Spieler archivieren', `${p.name} archivieren? Er erscheint dann nicht mehr in der Auswahl.`, 'Archivieren')) return;
      try { await db.savePlayer({...p, archived: !p.archived}); await load(); draw(); } catch (e) { toast(errText(e)); }
    });
  };
  draw();
}
