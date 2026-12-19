import threading, http.server, functools, socketserver
from playwright.sync_api import sync_playwright
import os
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
srv=socketserver.TCPServer(('127.0.0.1',0),functools.partial(Q,directory=ROOT)); port=srv.server_address[1]
threading.Thread(target=srv.serve_forever,daemon=True).start()
errs=[]; fails=0
def ok(msg, c):
    global fails
    print(('ok  ' if c else 'FAIL ')+msg); fails += 0 if c else 1
SETUP='''async () => {
  const db = window.__DART_DB__;
  const {generateBracket, defaultFormats} = await import('/js/engine/bracket.js');
  const t = await db.saveTournament({name: 'Freigabe-Test', event_date: '2026-12-28', format: 'double_ko'});
  const es = [];
  for (const n of ['Anna','Ben','Chris','Dani','Emil','Fritz','Gabi','Hans']) { const p = await db.savePlayer({name: n}); es.push(await db.saveEntry({tournament_id: t.id, kind: 'single', name: n, checked_in: true}, [p.id])); }
  for (let i = 1; i <= 4; i++) await db.addBoard(t.id, i);
  const b = generateBracket({format: 'double_ko', entries: es.map(e => e.id)});
  await db.createBracket(t.id, b, defaultFormats(b));
  await db.startTournament(t.id);
  return t.id;
}'''
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={'width':1280,'height':1000}); pg.on('pageerror',lambda e: errs.append(str(e)))
    pg.route('**/qrcode-generator@1.4.4/qrcode.js', lambda r: r.fulfill(path=os.environ.get('QR_LIB','/tmp/qrlib/node_modules/qrcode-generator/qrcode.js'), content_type='application/javascript'))
    pg.goto(f'http://127.0.0.1:{port}/test/admin_ui.html'); pg.wait_for_timeout(600)
    tid=pg.evaluate(SETUP)
    pg.goto(f'http://127.0.0.1:{port}/test/admin_ui.html#/turnier/{tid}/baum'); pg.wait_for_selector('[data-rel]')
    rounds=pg.evaluate(f"window.__DART_DB__.listRounds('{tid}')")
    w2=[r for r in rounds if r['key']=='W2'][0]
    pg.check(f'[data-rel="{w2["id"]}"]'); pg.wait_for_timeout(400)
    ok('Runde auf Freigabe gestellt', pg.evaluate(f"window.__DART_DB__.listRounds('{tid}')")[[r['key'] for r in rounds].index('W2')]['needs_release'])
    # WB-Runde 1 komplett spielen
    pg.evaluate(f"""(async()=>{{const db=window.__DART_DB__; for(let i=0;i<8;i++){{ const ms=await db.listMatches('{tid}'); const m=ms.find(x=>x.key.startsWith('W1-')&&['queued','ready'].includes(x.status)); if(!m) break; await db.setResult(m.id,'a',0,0,2,0,false); await db.assignBoards('{tid}'); }} }})()""")
    pg.goto(f'http://127.0.0.1:{port}/test/admin_ui.html#/turnier/{tid}/spielbetrieb'); pg.wait_for_selector('.hold-card')
    ms=pg.evaluate(f"window.__DART_DB__.listMatches('{tid}')")
    w2m=[m for m in ms if m['key'].startswith('W2-')]
    ok('WB-Halbfinale nicht automatisch aufgerufen', all(m['status']=='ready' and not m['board_id'] for m in w2m))
    ok('Block „Wartet auf Freigabe“ zeigt beide Spiele', pg.locator('[data-release]').count()==2)
    pass
    pg.locator('[data-release]').first.click(); pg.wait_for_selector('.rel-opt')
    boards=pg.evaluate(f"window.__DART_DB__.listBoards('{tid}')"); b4=[x for x in boards if x['number']==4][0]
    pg.check(f'input[name=b][value="{b4["id"]}"]'); pg.click('.modal button:has-text("Freigeben")'); pg.wait_for_timeout(500)
    ms=pg.evaluate(f"window.__DART_DB__.listMatches('{tid}')")
    rel=[m for m in ms if m['key'].startswith('W2-') and m['board_id']==b4['id']]
    ok('Freigegeben auf Scheibe 4', len(rel)==1 and rel[0]['status']=='queued')
    ok('anderes Halbfinale wartet weiter', pg.locator('[data-release]').count()==1)
    pg.locator('[data-stage]').first.click(); pg.wait_for_timeout(300)
    ok('Bühne zeigt das wartende Spiel', pg.evaluate(f"window.__DART_DB__.getTournament('{tid}')")['screen']['mode']=='stage')
    b.close()
ok('keine JS-Fehler', not errs); print(errs[:3]); print('FAILS', fails)
raise SystemExit(1 if fails else 0)
