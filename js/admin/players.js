/* Spielerverwaltung (zentral, turnierübergreifend) */
import {esc, toast, modal, confirmDialog} from '../ui/common.js';
import {errText} from '../db.js';

export function playerLabel(p) { return p.nickname ? `${p.name} „${p.nickname}“` : p.name; }

const FORM = `<div class="form2">
  <label>Name<input name="name" required></label>
  <label>Spielername / Spitzname<input name="nickname" placeholder="optional"></label>
  <label>Geburtsjahr<input name="birth_year" type="number" min="1920" max="2025" placeholder="optional"></label>
  <label>Walk-on-Song<input name="walkon_song" placeholder="z. B. Sweet Caroline"></label>
  <label class="full">Notiz (nur für die Turnierleitung)<input name="notes"></label>
</div>`;

/** Dialog „Spieler anlegen/bearbeiten“. Liefert den gespeicherten Spieler oder null. */
export async function editPlayer(db, p = {}) {
  const r = await modal({
    title: p.id ? 'Spieler bearbeiten' : 'Neuer Spieler', body: FORM,
    buttons: [{label: 'Abbrechen', value: null}, {label: 'Speichern', value: 'ok', primary: true}],
    onMount: f => { for (const k of ['name', 'nickname', 'birth_year', 'walkon_song', 'notes']) f[k].value = p[k] ?? ''; },
    validate: f => f.name.value.trim() ? '' : 'Bitte einen Namen eingeben.',
  });
  if (!r) return null;
  const f = r.form;
  try {
    return await db.savePlayer({...p, name: f.name.value.trim(), nickname: f.nickname.value.trim(),
      birth_year: f.birth_year.value ? +f.birth_year.value : null, walkon_song: f.walkon_song.value.trim(), notes: f.notes.value.trim()});
  } catch (e) { toast(errText(e)); return null; }
}

export async function renderPlayers(main, {db}) {
  let players = await db.listPlayers();
  let q = '', showArchived = false;
  const draw = () => {
    const list = players.filter(p => (showArchived || !p.archived) && (!q || (p.name + ' ' + (p.nickname || '')).toLowerCase().includes(q)));
    main.innerHTML = `<div class="row" style="margin-bottom:16px"><h1 style="margin:0">Spieler</h1><span class="mut">${players.filter(p => !p.archived).length}</span>
        <div class="spacer"></div><button class="btn primary" id="add">+ Spieler</button></div>
      <div class="card stack">
        <div class="row"><input id="q" placeholder="Suchen …" value="${esc(q)}" style="flex:1;min-width:180px">
          <label class="check"><input type="checkbox" id="arch" ${showArchived ? 'checked' : ''}> Archivierte zeigen</label></div>
        ${list.length ? `<table class="tbl"><thead><tr><th>Name</th><th>Spielername</th><th class="hide-sm">Jahrgang</th><th class="hide-sm">Walk-on-Song</th><th></th></tr></thead><tbody>
          ${list.map(p => `<tr class="${p.archived ? 'archived' : ''}"><td><b>${esc(p.name)}</b></td><td>${esc(p.nickname || '')}</td>
            <td class="hide-sm">${p.birth_year || ''}</td><td class="hide-sm">${esc(p.walkon_song || '')}</td>
            <td class="row" style="justify-content:flex-end"><button class="btn ghost small" data-edit="${p.id}">Bearbeiten</button>
            <button class="btn ghost small" data-arch="${p.id}">${p.archived ? 'Zurückholen' : 'Archivieren'}</button></td></tr>`).join('')}
          </tbody></table>` : `<p class="mut">${players.length ? 'Kein Treffer.' : 'Noch keine Spieler angelegt.'}</p>`}
        <p class="small mut">Spieler gelten für alle Turniere. Archivierte Spieler erscheinen nicht mehr in der Auswahl, ihre Ergebnisse bleiben erhalten.</p>
      </div>`;
    const qi = main.querySelector('#q');
    qi.oninput = () => { q = qi.value.trim().toLowerCase(); const pos = qi.selectionStart; draw(); const n = main.querySelector('#q'); n.focus(); n.setSelectionRange(pos, pos); };
    main.querySelector('#arch').onchange = e => { showArchived = e.target.checked; draw(); };
    main.querySelector('#add').onclick = async () => { const p = await editPlayer(db); if (p) { players = await db.listPlayers(); toast('Spieler angelegt'); draw(); } };
    main.querySelectorAll('[data-edit]').forEach(b => b.onclick = async () => {
      const p = await editPlayer(db, players.find(x => x.id === b.dataset.edit)); if (p) { players = await db.listPlayers(); draw(); }
    });
    main.querySelectorAll('[data-arch]').forEach(b => b.onclick = async () => {
      const p = players.find(x => x.id === b.dataset.arch);
      if (!p.archived && !await confirmDialog('Spieler archivieren', `${p.name} archivieren?`, 'Archivieren')) return;
      try { await db.savePlayer({...p, archived: !p.archived}); players = await db.listPlayers(); draw(); } catch (e) { toast(errText(e)); }
    });
  };
  draw();
}
