"""Oberflächentest des Counters mit Server-Attrappe (test/mockcounter.js).
Prüft: Anwurf, Aufnahmen, Bust, ungültige Eingabe, Checkout, Rückgängig, Netzausfall mit
Neuladen mitten im Spiel, Nachsenden, Spielende, nächstes Spiel. Start: python3 test/ui_counter_test.py
"""
import os, sys, threading, http.server, functools, socketserver
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get('SHOTS', '/tmp/shots'); os.makedirs(OUT, exist_ok=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.TCPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()

errors, fails = [], 0
def ok(name, cond):
    global fails
    print(('  ok  ' if cond else 'FAIL  ') + name); fails += 0 if cond else 1

PAGE = f'http://127.0.0.1:{port}/test/counter_ui.html'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None)
    ctx = b.new_context(viewport={'width': 1280, 'height': 800}, has_touch=True)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and 'favicon' not in (m.location or {}).get('url', '') and errors.append(m.text + ' ' + str((m.location or {}).get('url'))))
    page.goto(PAGE + '?k=abc'); page.evaluate('localStorage.clear(); window.__MOCK__.reset()'); page.goto(PAGE + '?k=abc')

    def server():
        off = page.evaluate('sessionStorage.getItem("offline")')
        return page.evaluate('window.__MOCK__.state()')
    def rest(i): return int(page.locator('.c-rest').nth(i).inner_text())
    def enter(n):
        for ch in str(n): page.click(f'.c-keys [data-k="{ch}"]')
        page.click('.c-keys [data-k="ok"]'); page.wait_for_timeout(60)
    def settle(): page.wait_for_function('!document.querySelector("#sync") || document.querySelector("#sync").innerText.includes("gespeichert")', timeout=8000)

    page.wait_for_selector('text=Wer wirft an?')
    page.screenshot(path=f'{OUT}/c1_aufruf.png')
    page.click('[data-first="a"]'); page.wait_for_selector('.c-keys')
    ok('Anwurf gesetzt, Tastatur da', rest(0) == 501 and rest(1) == 501)
    page.screenshot(path=f'{OUT}/c2_start.png')

    page.click('[data-q="180"]'); ok('Schnellwahl 180', rest(0) == 321)
    enter(60); ok('B wirft 60', rest(1) == 441)
    enter(179); ok('179 abgelehnt', rest(0) == 321 and page.locator('#toast.on').count() == 1)
    enter(180); enter(60)            # A 141, B 381
    ok('Checkout-Hinweis 141', 'T20' in page.locator('.c-hint').nth(0).inner_text())
    page.screenshot(path=f'{OUT}/c3_checkout_hinweis.png')
    enter(160); ok('Bust (160 auf 141)', rest(0) == 141)
    enter(100)                        # B 281
    # Rückgängig
    enter(45); ok('A 45 → 96', rest(0) == 96)
    page.click('#undo'); page.wait_for_timeout(100); ok('Rückgängig', rest(0) == 141)
    settle()
    ok('Server identisch nach Rückgängig', len(server()['matches'][0]['visits']) == 6)

    # Netzausfall + Neuladen mitten im Spiel
    page.evaluate('sessionStorage.setItem("offline", "1")')
    enter(141); page.wait_for_selector('text=Mit dem wievielten Dart?')
    page.click('[data-darts="3"]'); page.wait_for_timeout(100)
    ok('Leg 1 an A, neues Leg (B wirft an)', rest(0) == 501 and page.locator('.c-side.on .c-name').inner_text().strip() == 'Die Doppelpacker')
    enter(100); enter(180)
    page.wait_for_timeout(3500)
    ok('Anzeige „Keine Verbindung“', 'Keine Verbindung' in page.inner_text('#sync'))
    page.screenshot(path=f'{OUT}/c4_offline.png')
    page.reload(); page.wait_for_selector('.c-keys')
    ok('Nach Neuladen offline: Stand wiederhergestellt', rest(0) == 321 and rest(1) == 401)
    enter(100)                        # B 301
    page.evaluate('sessionStorage.removeItem("offline")'); page.evaluate('window.dispatchEvent(new Event("online"))')
    settle()
    ok('Nach Wiederverbindung alles nachgesendet', len(server()['matches'][0]['visits']) == 10)

    enter(180); enter(101); enter(141)  # A 141, B 200, A checkout → Spielende
    page.wait_for_selector('text=Mit dem wievielten Dart?'); page.click('[data-darts="3"]')
    page.wait_for_selector('text=Spiel beendet')
    ok('Spielende 2:0', 'Anna gewinnt' in page.inner_text('.modal') and '2:0' in page.inner_text('.modal'))
    page.screenshot(path=f'{OUT}/c5_ende.png')
    page.click('#confirm')
    page.wait_for_selector('text=Wer wirft an?', timeout=8000)
    ok('Ergebnis gemeldet, nächstes Spiel aufgerufen', server()['matches'][0]['status'] == 'done' and 'Ben' in page.inner_text('body'))

    # Zweites Gerät
    page.evaluate('sessionStorage.setItem("other", "1")'); page.reload(); page.wait_for_timeout(400)
    ok('Hinweis bei zweitem Gerät', page.locator('.c-warn').count() == 1)

    # Handy hoch
    page.evaluate('sessionStorage.removeItem("other")')
    page.set_viewport_size({'width': 390, 'height': 844}); page.reload(); page.click('[data-first="b"]'); page.wait_for_selector('.c-keys')
    enter(85); enter(140)
    page.screenshot(path=f'{OUT}/c6_handy.png', full_page=True)
    b.close()

ok('keine JavaScript-Fehler', not errors)
for e in errors: print('   ', e)
sys.exit(1 if fails else 0)
