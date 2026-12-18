"""Notbetrieb komplett: Paket herunterladen → ohne Server öffnen → ganzes Turnier zu Ende spielen →
Hallenansicht → Ergebnisse sichern → in der App zurückspielen. Die App (Mock) rechnet mit der Original-Engine:
weicht der Notbetrieb irgendwo ab, gibt es beim Zurückspielen Abweichungen."""
import os, random, threading, http.server, functools, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = '/tmp/shots'; os.makedirs(OUT, exist_ok=True); DL = '/tmp/nf'; os.makedirs(DL, exist_ok=True)
QR = os.environ.get('QR_LIB')
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.TCPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT)); port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
fails = []; errors = []
def ok(n, c): print(('  ok  ' if c else 'FAIL  ') + n); c or fails.append(n)
SETUP = """async (n) => {
  const db = window.__DART_DB__;
  const {generateBracket, drawOrder, defaultFormats} = await import('/js/engine/bracket.js');
  const t = await db.saveTournament({name: 'Notfall-Test', event_date: '2026-12-28', format: 'double_ko', grand_final_reset: true});
  const es = [];
  for (let i = 0; i < n; i++) { const p = await db.savePlayer({name: 'Spieler ' + (i + 1)}); es.push(await db.saveEntry({tournament_id: t.id, kind: 'single', name: 'Spieler ' + (i + 1), checked_in: true}, [p.id])); }
  for (let i = 1; i <= 4; i++) await db.addBoard(t.id, i);
  const b = generateBracket({format: 'double_ko', grandFinalReset: true, entries: drawOrder(es.map(e => e.id), [], Math.random)});
  const f = defaultFormats(b); const qf = b.rounds.find(r => r.bracket === 'W' && r.round_no === 2); f[qf.key] = {sets: 2, legs: 3};   // eine Runde mit Sets
  await db.createBracket(t.id, b, f); await db.startTournament(t.id);
  // zwei Spiele noch „online“ beendet
  for (const m of (await db.listMatches(t.id)).filter(m => m.status === 'queued').slice(0, 2)) await db.setResult(m.id, 'a', 0, 0, 2, 0, false);
  return t.id; }"""
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 860}, accept_downloads=True)
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append('admin: ' + str(e)))
    if QR: pg.route('**/qrcode-generator@1.4.4/qrcode.js', lambda r: r.fulfill(path=QR, content_type='application/javascript'))
    pg.goto(f'http://127.0.0.1:{port}/test/admin_ui.html'); pg.wait_for_timeout(800)
    pg.evaluate("localStorage.setItem('dart:help-seen','1')")
    tid = pg.evaluate(SETUP, int(os.environ.get("NF_N", "13")))
    pg.evaluate(f"location.hash = '#/turnier/{tid}/notfall'"); pg.wait_for_selector('#nfDl')
    ok('Reiter „Notfall & Export“ da', pg.is_visible('text=Notbetrieb (ohne Internet)'))
    with pg.expect_download() as d: pg.click('#nfDl')
    pkg = os.path.join(DL, 'paket.html'); d.value.save_as(pkg)
    ok('Notfallpaket ist eine einzelne HTML-Datei', os.path.getsize(pkg) > 5000 and '<script>' in open(pkg).read() and 'import ' not in open(pkg).read().split('<script>')[1][:200])
    pg.screenshot(path=f'{OUT}/n0_reiter.png', full_page=True)

    # --- Notbetrieb: Datei ohne Server öffnen, Netz aus ---
    off = b.new_context(viewport={'width': 1280, 'height': 860}, accept_downloads=True); off.set_offline(True)
    nf = off.new_page(); nf.on('pageerror', lambda e: errors.append('notfall: ' + str(e)))
    nf.goto('file://' + pkg); nf.wait_for_selector('.nh')
    ok('Notbetrieb startet ohne Internet', nf.is_visible('text=NOTBETRIEB'))
    ok('Scheiben belegt', nf.locator('.card.busy').count() >= 1)
    nf.screenshot(path=f'{OUT}/n1_notbetrieb.png', full_page=True)
    rnd = random.Random(int(os.environ.get("NF_SEED", "7"))); n = 0
    while nf.locator('[data-res]').count():
        nf.click('[data-res] >> nth=0'); nf.wait_for_selector('.modal')
        nf.check(f'.modal input[name=w] >> nth={rnd.randint(0, 1)}')
        opts = nf.locator('.modal select[name=l] option').count(); nf.select_option('.modal select[name=l]', index=rnd.randint(0, opts - 1))
        if n == 0: nf.screenshot(path=f'{OUT}/n2_ergebnis.png')
        nf.click('.modal button.primary'); nf.wait_for_selector('.modal', state='detached', timeout=3000); n += 1
        if n == 5:   # zwischendurch: Hallenansicht + Neuladen (Stand bleibt erhalten)
            hall = off.new_page(); hall.set_viewport_size({'width': 1920, 'height': 1080}); hall.goto('file://' + pkg + '#halle'); hall.wait_for_selector('.hmain')
            ok('Hallenansicht zeigt „An die Scheibe“ und letzte Ergebnisse', hall.is_visible('text=An die Scheibe') and hall.locator('.hres').count() >= 1)
            hall.screenshot(path=f'{OUT}/n3_halle.png'); hall.close()
            nf.reload(); nf.wait_for_selector('.nh')
            print('    Kopf nach Neuladen:', nf.inner_text('.nh').split(chr(10))[1]); ok('nach Neuladen sind die Ergebnisse noch da', '5 Ergebnisse' in nf.inner_text('.nh'))
        if n > 140: break
    ok(f'ganzes Turnier im Notbetrieb gespielt ({n} Ergebnisse)', nf.is_visible('text=Alle Spiele sind gespielt'))
    nf.click('[data-tab=baum]'); nf.screenshot(path=f'{OUT}/n4_baum.png', full_page=True)
    with nf.expect_download() as d: nf.click('#saveRes')
    res = os.path.join(DL, 'ergebnisse.json'); d.value.save_as(res)

    # --- zurück in die App ---
    if os.environ.get('NF_CONFLICT'):
        # dasselbe Spiel wurde parallel in der App (Counter) anders beendet
        import json; first = json.load(open(res))['results'][0]
        pg.evaluate("""async ([tid, key, side]) => { const db = window.__DART_DB__; const m = (await db.listMatches(tid)).find(x => x.key === key);
          await db.setResult(m.id, side === 'a' ? 'b' : 'a', 0, 0, 0, 2, false); }""", [tid, first['key'], first['winner_side']])
        pg.set_input_files('#nfFile', res); pg.click('.modal button:has-text("Übernehmen")'); pg.wait_for_selector('text=übernommen', timeout=30000)
        txt = pg.inner_text('#nfOut'); print('   ', txt.split('\n')[0])
        ok('Konflikt wird erkannt und angezeigt', 'Bitte prüfen' in txt and 'schon anders beendet' in txt and '0 mit Abweichung' not in txt)
        pg.screenshot(path=f'{OUT}/n6_konflikt.png', full_page=True)
        print('FEHLER:', fails) if fails else print('alles ok'); raise SystemExit
    pg.set_input_files('#nfFile', res); pg.click('.modal button:has-text("Übernehmen")')
    pg.wait_for_selector('text=übernommen', timeout=30000)
    txt = pg.inner_text('#nfOut'); print('   ', txt.split('\n')[0])
    ok('alle Ergebnisse übernommen, keine Abweichung', f'{n} übernommen' in txt and '0 mit Abweichung' in txt)
    st = pg.evaluate(f"window.__DART_DB__.getTournament('{tid}').then(t => t.status)")
    ok('Turnier in der App beendet (gleicher Baum wie Notbetrieb)', st == 'finished')
    pg.screenshot(path=f'{OUT}/n5_rueckimport.png', full_page=True)
    pg.set_input_files('#nfFile', res); pg.click('.modal button:has-text("Übernehmen")'); pg.wait_for_timeout(1500)
    ok('zweites Hochladen: nichts doppelt', f'{n} waren schon eingetragen' in pg.inner_text('#nfOut'))
    # Excel-Export (SheetJS lokal statt CDN)
    XL = os.environ.get('XLSX_LIB')
    if XL:
        pg.route('**/xlsx@0.18.5/dist/xlsx.full.min.js', lambda r: r.fulfill(path=XL, content_type='application/javascript'))
        with pg.expect_download() as d: pg.click('#xlsx')
        xp = os.path.join(DL, 'export.xlsx'); d.value.save_as(xp)
        import openpyxl; wb = openpyxl.load_workbook(xp)
        ok('Excel: Blätter Übersicht, Startplätze, Spiele, Ranglisten, Aufnahmen', wb.sheetnames == ['Übersicht', 'Startplätze', 'Spiele', 'Ranglisten', 'Aufnahmen'])
        sp = wb['Spiele']; ok(f'Excel: alle beendeten Spiele ({sp.max_row - 1})', sp.max_row - 1 == n + 2)
        st = wb['Startplätze']; ok('Excel: Startplätze mit Platzierung', st.max_row - 1 == int(os.environ.get('NF_N', '13')) and st['A2'].value == 1)
        print('    Übersicht:', [tuple(c.value for c in r) for r in wb['Übersicht'].iter_rows(min_row=1, max_row=3)])
ok('keine JavaScript-Fehler', not errors or print(errors))
print('FEHLER:', fails) if fails else print('alles ok')
