import os, sys, threading, http.server, functools, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = '/tmp/shots'; os.makedirs(OUT, exist_ok=True)
QR = os.environ.get('QR_LIB')
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.TCPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT)); port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
fails = []; errors = []
def ok(name, cond):
    print(('  ok  ' if cond else 'FAIL  ') + name); cond or fails.append(name)
PUSH = """([side, score, extra]) => { const m = window.__LIVE_MATCH__, db = window.__DART_DB__;
  const vs = db._vs = (db._vs || 0) + 1;
  db._pushVisit(Object.assign({id: crypto.randomUUID(), tournament_id: 'T1', match_id: m.id, side, entry_id: side === 'a' ? m.entry_a : m.entry_b,
    seq_no: 100 + vs, set_no: 1, leg_no: 2, visit_no: 2 + vs, score, darts: 3, bust: false, checkout: false}, extra || {})); }"""
with sync_playwright() as p:
    b = p.chromium.launch()
    def newpage(url):
        pg = b.new_page(viewport={'width': 1920, 'height': 1080})
        pg.on('pageerror', lambda e: errors.append(str(e)))
        if QR: pg.route('**/qrcode-generator@1.4.4/qrcode.js', lambda r: r.fulfill(path=QR, content_type='application/javascript'))
        pg.goto(url); return pg
    base = f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=tv'
    st = newpage(base + '&mode=stage'); st.wait_for_selector('.h-stage .h-hist'); st.wait_for_timeout(500)
    ok('Bühne: beim Laden keine Einblendung', st.query_selector('#hpop.on') is None)
    ok('Bühne: Leg-Verlauf sichtbar', st.locator('.h-hist .h-chip').count() >= 2)
    st.evaluate(PUSH, ['b', 100, None]); st.wait_for_timeout(450)
    ok('Bühne: neue Aufnahme wird eingeblendet', st.is_visible('#hpop.on') and '100' in st.inner_text('#hpop'))
    ok('Einblendung zeigt Rest', 'Rest 221' in st.inner_text('#hpop'))
    st.screenshot(path=f'{OUT}/p1_einblendung.png')
    st.wait_for_timeout(3700)
    ok('Einblendung verschwindet wieder', st.query_selector('#hpop.on') is None)
    ok('danach im Verlauf (markiert)', st.inner_text('.h-chip.new') == '100')
    st.screenshot(path=f'{OUT}/p2_verlauf.png')
    st.evaluate(PUSH, ['a', 180, None]); st.wait_for_timeout(450)
    ok('180 als Maximum', 'MAXIMUM' in st.inner_text('#hpop').upper()); st.screenshot(path=f'{OUT}/p3_180.png')
    st.wait_for_timeout(5300)
    st.evaluate(PUSH, ['b', 77, {'bust': True}]); st.wait_for_timeout(450)
    ok('Überworfen angezeigt', 'ÜBERWORFEN' in st.inner_text('#hpop').upper()); st.screenshot(path=f'{OUT}/p4_bust.png')
    au = newpage(base + '&sec=60'); au.wait_for_selector('.h-split'); au.wait_for_timeout(500)
    ok('Betrieb: "zuletzt" an den Spielkarten', au.locator('.h-lastv').count() >= 1)
    au.evaluate(PUSH, ['b', 60, None]); au.wait_for_timeout(450)
    ok('Betrieb: normale Aufnahme ohne Einblendung', au.query_selector('#hpop.on') is None)
    au.evaluate(PUSH, ['a', 180, None]); au.wait_for_timeout(450)
    ok('Betrieb: 180 wird mit Scheibe eingeblendet', au.is_visible('#hpop.on') and 'Scheibe' in au.inner_text('#hpop'))
    au.wait_for_timeout(5400); au.screenshot(path=f'{OUT}/p5_betrieb.png')
ok('keine JavaScript-Fehler', not errors or print(errors))
print('FEHLER:', fails) if fails else print('alles ok')
