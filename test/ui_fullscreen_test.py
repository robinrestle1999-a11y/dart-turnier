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
    def newpage(w, h, touch=False, script=None):
        ctx = b.new_context(viewport={'width': w, 'height': h}, has_touch=touch)
        if script: ctx.add_init_script(script)
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: 'supabase-js' in str(e) or errors.append(str(e)))
        if QR: pg.route('**/qrcode-generator@1.4.4/qrcode.js', lambda r: r.fulfill(path=QR, content_type='application/javascript'))
        return pg
    # Hallen-Bildschirm: erster Klick / Fernbedienungstaste → Vollbild, Knopf blendet aus
    tv = newpage(1920, 1080)
    tv.goto(f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=tv'); tv.wait_for_selector('.h-split')
    ok('TV: Vollbild-Knopf sichtbar', tv.is_visible('.fs-btn'))
    tv.keyboard.press('Enter'); tv.wait_for_timeout(300)
    ok('TV: Taste (Fernbedienung OK) schaltet Vollbild ein', tv.evaluate('!!document.fullscreenElement'))
    tv.wait_for_timeout(4500)
    ok('TV: Knopf und Mauszeiger blenden sich aus', tv.evaluate("document.querySelector('.fs-btn').classList.contains('hide') && document.documentElement.classList.contains('idle')"))
    tv.evaluate('document.exitFullscreen()'); tv.wait_for_timeout(300)
    tv.mouse.click(900, 500); tv.wait_for_timeout(300)
    ok('TV: nach bewusstem Verlassen kein Zwangs-Vollbild', not tv.evaluate('!!document.fullscreenElement'))
    tv.click('.fs-btn'); tv.wait_for_timeout(300)
    ok('TV: Knopf schaltet wieder ein', tv.evaluate('!!document.fullscreenElement'))
    # Counter auf Tablet: erster Tipp → Vollbild, Knopf oben
    c = newpage(1280, 800, True)
    c.goto(f'http://127.0.0.1:{port}/test/counter_ui.html?k=abc'); c.evaluate('localStorage.clear(); window.__MOCK__.reset()')
    c.goto(f'http://127.0.0.1:{port}/test/counter_ui.html?k=abc'); c.wait_for_timeout(800)
    c.screenshot(path=f'{OUT}/fs_counter.png')
    c.mouse.click(640, 400); c.wait_for_timeout(300)
    ok('Counter: erster Tipp schaltet Vollbild ein', c.evaluate('!!document.fullscreenElement'))
    ok('Counter merkt sich Ansicht für Startbildschirm', 'counter' in (c.evaluate("localStorage.getItem('dart:last-page')") or ''))
    # iPhone-artig: keine Vollbild-Schnittstelle → Hinweis Home-Bildschirm
    ios = "Object.defineProperty(Element.prototype,'requestFullscreen',{value:undefined});Object.defineProperty(Document.prototype,'fullscreenEnabled',{get:()=>false});Object.defineProperty(navigator,'userAgent',{get:()=>'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'});"
    ph = newpage(390, 844, True, ios)
    ph.goto(f'http://127.0.0.1:{port}/test/counter_ui.html?k=abc'); ph.wait_for_timeout(800)
    ph.click('.fs-btn'); ph.wait_for_timeout(200)
    ok('iPhone: Hinweis "Zum Home-Bildschirm"', 'Home-Bildschirm' in ph.inner_text('.fs-hint'))
    ph.screenshot(path=f'{OUT}/fs_iphone_hint.png')
    # Als App vom Startbildschirm: kein Knopf, Startseite leitet zur letzten Ansicht
    app = newpage(390, 844, True, "matchMedia=(q=>({matches:/standalone|fullscreen/.test(q),addEventListener(){},addListener(){}}));")
    app.goto(f'http://127.0.0.1:{port}/test/counter_ui.html?k=abc'); app.wait_for_timeout(600)
    ok('App-Modus: kein Vollbild-Knopf nötig', app.query_selector('.fs-btn') is None)
    app.evaluate("localStorage.setItem('dart:last-page','counter.html?k=abc')"); app.goto(f'http://127.0.0.1:{port}/index.html?app=1'); app.wait_for_timeout(500)
    ok('Startbildschirm-Symbol öffnet zuletzt genutzte Ansicht', 'counter' in app.url and 'k=abc' in app.url)
ok('keine JavaScript-Fehler', not errors or print(errors))
print('FEHLER:', fails) if fails else print('alles ok')
