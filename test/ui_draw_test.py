import os, time, threading, http.server, functools, socketserver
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
    pg = b.new_page(viewport={'width': 1920, 'height': 1080})
    pg.on('pageerror', lambda e: errors.append(str(e)))
    if QR: pg.route('**/qrcode-generator@1.4.4/qrcode.js', lambda r: r.fulfill(path=QR, content_type='application/javascript'))
    pg.goto(f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=tv'); pg.wait_for_selector('.h-split')
    sc = lambda d: pg.evaluate('d => window.__DART_DB__._screen(d)', d)
    sc({'mode': 'draw', 'step': 0}); pg.wait_for_selector('.dr-main')
    n = pg.locator('.dr-grid li').count()
    ok(f'Show aufgebaut: {n} Paarungen, Lostopf mit 12 Namen', n == 8 and pg.locator('.dr-chip').count() == 12)
    pg.screenshot(path=f'{OUT}/d0_start.png')
    sc({'mode': 'draw', 'step': 1}); pg.wait_for_timeout(1200)
    ok('Namen rattern (Spielautomat)', pg.locator('.dr-slot.a.spin').count() == 1)
    pg.screenshot(path=f'{OUT}/d1_spin.png')
    pg.wait_for_selector('.dr-slot.b.land', timeout=8000); pg.wait_for_timeout(300)
    pg.screenshot(path=f'{OUT}/d2_paarung.png')
    pg.wait_for_selector('.dr-grid li.on', timeout=6000)
    ok('Paarung landet in der Übersicht', pg.locator('.dr-grid li.on').count() == 1)
    ok('gezogene Namen verschwinden aus dem Lostopf', pg.locator('.dr-chip').count() < 12)
    # Automatik: ab jetzt alle 10 s eine Paarung
    pg.wait_for_timeout(500)
    sc({'mode': 'draw', 'step': 1, 'auto': True, 'since': int(time.time() * 1000)})
    pg.wait_for_function("document.querySelectorAll('.dr-grid li.on').length >= 2", timeout=12000)
    ok('Automatik zieht die nächste Paarung', True)
    # Neu laden mitten in der Show → bereits gezogene sofort da
    pg.reload(); pg.wait_for_selector('.h-split, .dr-main')
    sc({'mode': 'draw', 'step': 3, 'auto': False}); pg.wait_for_selector('.dr-main'); pg.wait_for_timeout(300)
    ok('nach Neuladen: gezogene Paarungen sofort sichtbar', pg.locator('.dr-grid li.on').count() == 3)
    sc({'mode': 'draw', 'step': 8, 'auto': False})
    pg.wait_for_selector('.dr-final', timeout=90000); pg.wait_for_timeout(1500)
    ok('alle gezogen → „Die Auslosung steht!“', pg.locator('.dr-grid li.on').count() == 8 and pg.locator('.dr-chip').count() == 0)
    ok('Freilose gekennzeichnet', pg.locator('.dr-grid li.bye').count() == 4)
    pg.screenshot(path=f'{OUT}/d3_fertig.png')
    sc({'mode': 'draw', 'step': 0}); pg.wait_for_timeout(500)
    ok('Von vorne: Übersicht wieder leer', pg.locator('.dr-grid li.on').count() == 0)
    sc({'mode': 'auto'}); pg.wait_for_selector('.h-split')
    ok('zurück zum Turnierbetrieb', True)
    # 16 Paarungen (32er-Baum): eine Spalte, alles lesbar
    pg2 = b.new_page(viewport={'width': 1920, 'height': 1080}); pg2.on('pageerror', lambda e: errors.append(str(e)))
    if QR: pg2.route('**/qrcode-generator@1.4.4/qrcode.js', lambda r: r.fulfill(path=QR, content_type='application/javascript'))
    pg2.goto(f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=tv&big=1'); pg2.wait_for_selector('.h-main')
    pg2.evaluate("d => window.__DART_DB__._screen(d)", {'mode': 'draw', 'step': 16, 'auto': False}); pg2.wait_for_selector('.dr-main')
    pg2.wait_for_timeout(1500)
    lay = pg2.evaluate("""(() => { const li = [...document.querySelectorAll('.dr-grid li')], r = li.map(e => e.getBoundingClientRect());
      return {n: li.length, oneCol: new Set(r.map(x => Math.round(x.left))).size === 1, inside: r.every(x => x.bottom <= innerHeight - 4),
        cut: [...document.querySelectorAll('.dr-grid li b')].filter(b => b.scrollHeight > b.clientHeight + 2).length}; })()""")
    ok(f'16 Paarungen in einer Spalte, alle sichtbar, nichts abgeschnitten {lay}', lay['n'] == 16 and lay['oneCol'] and lay['inside'] and lay['cut'] == 0)
    pg2.screenshot(path=f'{OUT}/d4_16paarungen.png')
ok('keine JavaScript-Fehler', not errors or print(errors))
print('FEHLER:', fails) if fails else print('alles ok')
