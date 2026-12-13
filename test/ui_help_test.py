import os, threading, http.server, functools, socketserver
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
with sync_playwright() as p:
    b = p.chromium.launch()
    def newpage(url, w=1280, h=800, touch=False):
        ctx = b.new_context(viewport={'width': w, 'height': h}, has_touch=touch)
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: 'supabase-js' in str(e) or errors.append(str(e)))
        if QR: pg.route('**/qrcode-generator@1.4.4/qrcode.js', lambda r: r.fulfill(path=QR, content_type='application/javascript'))
        pg.goto(url); pg.wait_for_timeout(700); return pg
    a = newpage(f'http://127.0.0.1:{port}/test/admin_ui.html')
    ok('Admin: Hilfe-Knopf unten rechts', a.is_visible('.help-btn'))
    ok('Erster Besuch: Hinweis "Neu hier?"', a.is_visible('.help-tip'))
    a.screenshot(path=f'{OUT}/hl0_knopf.png')
    a.click('.help-btn'); a.wait_for_timeout(400)
    ok('Turnierliste → Thema "Was kann das Tool?"', a.inner_text('.help-title') == 'Was kann das Tool?')
    ok('Hinweis danach weg', a.query_selector('.help-tip') is None)
    a.click('text=‹ Alle Themen'); a.wait_for_timeout(200)
    n = a.locator('.help-toc a').count(); ok(f'Inhaltsverzeichnis mit allen Themen ({n})', n >= 16)
    a.screenshot(path=f'{OUT}/hl1_inhalt.png')
    a.click('.help-toc a >> nth=0'); seen = 1
    while a.query_selector('.help-next'):
        a.click('.help-next'); seen += 1
    ok(f'Mit "Weiter" alle Themen durchlesbar ({seen})', seen == n)
    a.fill('.help-search', 'passwort vergessen'); a.wait_for_timeout(200)
    ok('Suche findet "Passwort vergessen"', 'Wenn etwas nicht klappt' in a.inner_text('.help-hits'))
    a.screenshot(path=f'{OUT}/hl2_suche.png')
    a.keyboard.press('Escape'); a.wait_for_timeout(300)
    ok('Esc schließt', not a.evaluate("document.querySelector('.help-panel').classList.contains('on')"))
    # Kontext in der Turnierleitung: Reiter Spielbetrieb
    a.evaluate("location.hash = '#/turnier/x/spielbetrieb'"); a.click('.help-btn'); a.wait_for_timeout(300)
    ok('Reiter Spielbetrieb → Thema Spielbetrieb', a.inner_text('.help-title') == 'Spielbetrieb')
    a.screenshot(path=f'{OUT}/hl3_spielbetrieb.png')
    a.keyboard.press('Escape'); a.click('text=Abmelden'); a.wait_for_timeout(500)
    a.click('.seg [data-mode=new]'); a.wait_for_timeout(200); a.click('.help-btn'); a.wait_for_timeout(300)
    ok('Anmeldeseite "Neues Turnier" → Thema "Neues Turnier anlegen"', a.inner_text('.help-title') == 'Neues Turnier anlegen')
    a.screenshot(path=f'{OUT}/hl7_neues_turnier.png')
    # Counter am Handy
    c = newpage(f'http://127.0.0.1:{port}/test/counter_ui.html?k=abc', 390, 844, True)
    ok('Counter: Hilfe-Knopf oben', c.is_visible('.help-btn.top'))
    c.screenshot(path=f'{OUT}/hl4_counter_handy.png')
    c.evaluate("localStorage.setItem('dart:help-seen','1')")
    c.click('.help-btn'); c.wait_for_timeout(400)
    ok('Counter → Thema Counter', 'Counter' in c.inner_text('.help-title'))
    c.screenshot(path=f'{OUT}/hl5_counter_hilfe.png')
    l = newpage(f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=live', 390, 844, True)
    bb = l.locator('.help-btn').bounding_box(); fb = l.locator('.fs-btn').bounding_box()
    ok('Live: Hilfe und Vollbild überlappen nicht', bb['x'] > fb['x'] + fb['width'])
    l.screenshot(path=f'{OUT}/hl6_live.png')
ok('keine JavaScript-Fehler', not errors or print(errors))
print('FEHLER:', fails) if fails else print('alles ok')
