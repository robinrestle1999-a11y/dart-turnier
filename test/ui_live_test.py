"""Oberflächentest Live- und TV-Ansicht mit halb gespieltem Turnier (test/live_scenario.js)."""
import os, sys, threading, http.server, functools, socketserver
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get('SHOTS', '/tmp/shots'); os.makedirs(OUT, exist_ok=True)
QR = os.environ.get('QR_LIB')
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.TCPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
errors, fails = [], 0
def ok(name, cond):
    global fails
    print(('  ok  ' if cond else 'FAIL  ') + name); fails += 0 if cond else 1

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None)
    def newpage(w, h):
        pg = b.new_page(viewport={'width': w, 'height': h})
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('console', lambda m: m.type == 'error' and 'favicon' not in str(m.location) and errors.append(m.text))
        if QR: pg.route('**/qrcode-generator@1.4.4/qrcode.js', lambda r: r.fulfill(path=QR, content_type='application/javascript'))
        return pg
    pg = newpage(390, 844)
    pg.goto(f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=live')
    pg.wait_for_selector('.lc-grid')
    ok('Live: laufendes Spiel mit Reststand', pg.locator('.lc.live .lc-rest').count() == 2)
    ok('Live: aufgerufenes Spiel mit Walk-on oder Name', pg.locator('.lc.queued').count() >= 1)
    pg.screenshot(path=f'{OUT}/l1_live.png', full_page=True)
    pg.click('.chips button:has-text("2")'); pg.wait_for_timeout(100)
    ok('Filter einzelne Scheibe', pg.locator('.lc').count() == 1)
    pg.click('[data-tab="statistik"]'); pg.wait_for_selector('.rank')
    ok('Statistik: Average-Rangliste', pg.locator('.rank li').count() >= 3)
    pg.click('[data-stat="n180"]'); ok('Statistik: 180er', pg.locator('.rank li').count() >= 1)
    pg.screenshot(path=f'{OUT}/l2_stats.png', full_page=True)
    pg.click('[data-tab="baum"]'); pg.wait_for_selector('.bracket'); ok('Baum', True)
    pg.click('[data-tab="ergebnisse"]'); pg.wait_for_selector('.li.res'); ok('Ergebnisse', pg.locator('.li.res').count() == 7)
    pg.screenshot(path=f'{OUT}/l3_ergebnisse.png', full_page=True)

    tv = newpage(1920, 1080)
    tv.goto(f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=tv&sec=5')
    tv.wait_for_selector('.tv-grid'); tv.wait_for_timeout(500)
    ok('TV: 4 Scheiben', tv.locator('.tv-grid .lc').count() == 4)
    tv.screenshot(path=f'{OUT}/t1_live.png')
    tv.wait_for_selector('.tv-2col', timeout=8000); tv.wait_for_timeout(300); tv.screenshot(path=f'{OUT}/t2_next.png'); ok('TV: Folie „Als Nächstes“', True)
    tv.wait_for_selector('.tv-tree', timeout=8000); tv.wait_for_timeout(300); tv.screenshot(path=f'{OUT}/t3_baum.png'); ok('TV: Folie Baum', True)
    tv.wait_for_selector('.tv-ranks', timeout=8000); tv.wait_for_timeout(300); tv.screenshot(path=f'{OUT}/t4_stats.png'); ok('TV: Folie Ranglisten', True)
    one = newpage(1920, 1080)
    one.goto(f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=tv&board=1'); one.wait_for_selector('.tv-single'); one.wait_for_timeout(300)
    one.screenshot(path=f'{OUT}/t5_scheibe.png'); ok('TV: einzelne Scheibe', True)
    b.close()
ok('keine JavaScript-Fehler', not errors)
for e in errors: print('   ', e)
sys.exit(1 if fails else 0)
