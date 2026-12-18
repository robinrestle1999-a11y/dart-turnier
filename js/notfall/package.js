/*
 * Notfallpaket: eine einzige HTML-Datei mit aktuellem Turnierstand (JSON) und der Notfall-App.
 * Wird in der Turnierleitung aus den bereits geladenen Daten erzeugt – klappt also auch, wenn das Netz schon weg ist.
 */
import {NOTFALL_APP} from './app.js';

const CSS = `
:root{--bg:#0F1412;--panel:#161d1a;--panel2:#1d2622;--line:#2b3833;--ink:#eef3f0;--mut:#93a39b;--brand:#2a8a57;--ok:#3dd68c;--bad:#e0574f;--warn:#e8b931}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
#app{max-width:1200px;margin:0 auto;padding:16px}
.mut{color:var(--mut)}.small{font-size:13px}.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.row.end{justify-content:flex-end;margin-top:14px}.sp{flex:1}
.btn{font:inherit;padding:8px 14px;border-radius:8px;border:1px solid var(--line);background:var(--panel2);color:var(--ink);cursor:pointer}
.btn.primary{background:var(--brand);border-color:var(--brand);color:#fff}.btn.ghost{background:none}.btn.small{padding:4px 9px;font-size:13px}.btn.danger{border-color:var(--bad);color:#ffb3ae}
.link{background:none;border:0;color:var(--ok);cursor:pointer;padding:0;margin-top:4px}
.nh{display:flex;flex-direction:column;gap:6px;padding:12px 14px;border:2px solid var(--warn);border-radius:12px;background:#221d0d}
.nh b{font-size:20px}.nb-badge{margin-left:10px;background:var(--warn);color:#1b1500;font-weight:800;font-size:12px;padding:2px 8px;border-radius:99px;vertical-align:3px}
.ntabs{display:flex;gap:4px;margin:14px 0;border-bottom:1px solid var(--line);flex-wrap:wrap}
.ntabs button{font:inherit;background:none;border:0;color:var(--mut);padding:10px 14px;cursor:pointer;border-bottom:3px solid transparent}
.ntabs button.on{color:var(--ink);border-color:var(--brand);font-weight:700}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:12px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:8px;margin-bottom:12px}
.card.busy{border-color:#6b5520}.card.off{opacity:.55}.card.win{border-color:var(--ok)}
.bno{display:inline-grid;place-items:center;min-width:30px;height:30px;border-radius:7px;background:var(--warn);color:#1b1500;font-weight:800}
.pair{font-size:18px}
table{width:100%;border-collapse:collapse}td{padding:7px 6px;border-bottom:1px solid var(--line);vertical-align:top}
select,input{font:inherit;padding:6px 8px;border-radius:7px;border:1px solid var(--line);background:var(--panel2);color:var(--ink)}
h3{margin:18px 0 8px}
.tree{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px}
.tm{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:6px 10px}
.tm .mut{display:flex}.tm.st-pending{border-style:dashed;background:none}.tm.st-queued,.tm.st-live{border-color:#6b5520}
.tr{display:flex;justify-content:space-between;gap:8px;padding:2px 0}.tr.w{color:var(--ok);font-weight:700}.tr.l{color:var(--mut)}
.modal{position:fixed;inset:0;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px;z-index:9}
.modal .card{max-width:460px;width:100%}.modal label{display:flex;flex-direction:column;gap:4px;margin-top:8px}.modal label.pick{flex-direction:row;align-items:center;gap:8px;font-size:17px}
.err{color:#ffb3ae;min-height:1em;margin:6px 0 0}
body.hall #app{max-width:none;padding:2vh 2.5vw;height:100vh;display:flex;flex-direction:column}
.hh{display:flex;justify-content:space-between;align-items:center;font-size:5vh;border-bottom:.4vh solid var(--warn);padding-bottom:1vh}
.hh .clock{font-variant-numeric:tabular-nums}
.hmain{flex:1;display:grid;grid-template-columns:1.3fr 1fr;gap:3vw;padding-top:2vh;min-height:0;overflow:hidden}
.hmain h2{font-size:3.6vh;color:var(--mut);margin:0 0 1.5vh}
.hcall{display:flex;gap:1.5vw;align-items:center;background:#211c0f;border:.2vh solid #6b5520;border-radius:1.4vh;padding:1.2vh 1.2vw;margin-bottom:1.2vh}
.hcall .bno{min-width:8vh;height:8vh;font-size:5vh;border-radius:1.2vh}
.hcall div,.hnext{display:flex;flex-direction:column;font-size:3.8vh;line-height:1.2}
.hnext{font-size:3vh;padding:1vh 0;border-bottom:1px solid var(--line)}.hnext b+b{font-weight:500;color:#cfdad4}
.hres{font-size:2.8vh;padding:.6vh 0}.hres span{margin-left:1vw}
`;

/** baut den Datenstand aus den geladenen Turnierdaten */
export function snapshot(S) {
  const pick = (o, ks) => Object.fromEntries(ks.map(k => [k, o[k] ?? null]));
  return {
    type: 'dart-notfallpaket', version: 1, createdAt: new Date().toISOString(),
    tournament: pick(S.t, ['id', 'code', 'name', 'event_date', 'format', 'start_score', 'out_mode', 'status']),
    entries: S.entries.map(e => pick(e, ['id', 'name', 'kind', 'seed'])),
    rounds: S.rounds.map(r => pick(r, ['id', 'key', 'bracket', 'round_no', 'name', 'sort', 'sched', 'sets_to_win', 'legs_to_win'])),
    boards: S.boards.map(b => pick(b, ['id', 'number', 'name', 'active'])),
    matches: S.matches.map(m => pick(m, ['id', 'key', 'round_id', 'position', 'status', 'entry_a', 'entry_b', 'bye_a', 'bye_b',
      'winner_to_key', 'winner_to_slot', 'loser_to_key', 'loser_to_slot', 'reset_key', 'conditional', 'board_id',
      'sets_to_win', 'legs_to_win', 'sets_a', 'sets_b', 'legs_a', 'legs_b', 'legs_total_a', 'legs_total_b', 'winner', 'loser', 'result_source'])),
  };
}

/** komplette HTML-Datei als Text */
export function packageHtml(snap) {
  const json = JSON.stringify(snap).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Notbetrieb – ${snap.tournament.name.replace(/</g, '')}</title><style>${CSS}</style></head>
<body><div id="app"></div>
<script>
/* Notfallpaket Dart-Turnier – Stand ${snap.createdAt}. Per Doppelklick öffnen, funktioniert ohne Internet. */
(${NOTFALL_APP.toString()})(${json});
</script></body></html>`;
}

export function downloadPackage(S) {
  const snap = snapshot(S);
  const html = packageHtml(snap);
  const a = document.createElement('a');
  const t = new Date();
  a.href = URL.createObjectURL(new Blob([html], {type: 'text/html'}));
  a.download = `Notfallpaket ${S.t.code} ${t.toLocaleDateString('de-DE').replace(/\./g, '-')} ${t.toTimeString().slice(0, 5).replace(':', '-')}.html`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  try { localStorage.setItem('dart:notfall-last:' + S.t.id, t.toISOString()); } catch { /* egal */ }
  return snap;
}
