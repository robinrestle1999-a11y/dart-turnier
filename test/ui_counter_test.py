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
    ok('Spielstatistik am Spielende', page.locator('.c-mstats td').count() >= 14 and 'Höchstes Finish' in page.inner_text('.c-mstats'))
    page.screenshot(path=f'{OUT}/c5_ende.png')
    page.click('#confirm')
    page.wait_for_selector('text=Wer wirft an?', timeout=8000)
    ok('Ergebnis gemeldet, nächstes Spiel aufgerufen', server()['matches'][0]['status'] == 'done' and 'Ben' in page.inner_text('body'))

    # Zweites Gerät
    page.evaluate('sessionStorage.setItem("other", "1")'); page.reload(); page.wait_for_timeout(400)
    ok('Hinweis bei zweitem Gerät', page.locator('.c-warn').count() == 1)

    # Handy hoch
    page.evaluate('sessionStorage.removeItem("other")')
    page.set_viewport_size({'width': 390, 'height': 844}); page.reload(); page.wait_for_selector('text=Wer wirft an?')
    page.click('.c-mode [data-mode="dart"]'); page.wait_for_timeout(100)
    ok('Auswahl sichtbar umgeschaltet', page.locator('.c-mode [data-mode="dart"].on').count() == 1)
    page.screenshot(path=f'{OUT}/c0_aufruf_handy.png')
    page.click('[data-first="b"]'); page.wait_for_selector('.c-dkeys')
    ok('Eingabe je Dart gewählt', page.locator('.c-dkeys [data-d]').count() == 22)
    def dart(n, m=1):
        if m > 1: page.click(f'[data-mult="{m}"]')
        page.click(f'.c-dkeys [data-d="{n}"]'); page.wait_for_timeout(40)
    dart(20, 3); dart(5)
    ok('laufender Rest während der Aufnahme', rest(1) == 436)
    page.click('#dback'); page.wait_for_timeout(50)
    ok('Dart zurück', rest(1) == 441 and page.locator('.c-darts i.set').count() == 1)
    dart(20, 3); dart(20, 3)
    ok('3 Darts = Aufnahme 180 gesendet', rest(1) == 321 and page.locator('.c-darts i.set').count() == 0)
    dart(0); page.click('#dcommit'); page.wait_for_timeout(50)          # Ben: Fehlwurf, Aufnahme beenden
    dart(20, 3); dart(20, 3); dart(20, 3)                               # Chris 141
    dart(0); dart(0); dart(0)                                           # Ben
    ok('Checkout-Hinweis für 3 Darts', 'T20' in page.locator('.c-side.on .c-hint').inner_text())
    dart(20, 3); ok('Hinweis passt sich an (81 mit 2 Darts)', 'T19' in page.locator('.c-side.on .c-hint').inner_text())
    dart(19, 3); dart(12, 2)
    page.wait_for_timeout(100)
    ok('Checkout mit D12 ohne Rückfrage, neues Leg', rest(1) == 501 and page.locator('text=Mit dem wievielten Dart?').count() == 0)
    settle()
    vs = [v for v in server()['matches'][1]['visits']]
    last = sorted(vs, key=lambda v: v['seq_no'])[-1]
    ok('Server erhält nur die Summe (141, Checkout, 3 Darts)', last['score'] == 141 and last['checkout'] and last['darts'] == 3)
    # Bust je Dart: Ben (a) beginnt Leg 2, wirft auf 501 nicht – Chris später; hier: Ben 3×T20, dann Chris Bust-Test über hohe Würfe ist zu lang → Bust direkt prüfen
    page.screenshot(path=f'{OUT}/c6_handy_je_dart.png', full_page=True)
    page.set_viewport_size({'width': 1280, 'height': 800}); page.wait_for_timeout(150)
    page.screenshot(path=f'{OUT}/c7_tablet_je_dart.png')
    b.close()

ok('keine JavaScript-Fehler', not errors)
for e in errors: print('   ', e)
sys.exit(1 if fails else 0)
