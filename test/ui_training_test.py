"""Oberflächentest Training: Gegnerwahl, Eingabe, Gegnerwürfe, Rückgängig, Neuladen, Spielende, Verlauf, ohne Verbindung.
Start: python3 test/ui_training_test.py"""
import os, threading, http.server, functools, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get('SHOTS', '/tmp/shots'); os.makedirs(OUT, exist_ok=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
B = f'http://127.0.0.1:{srv.server_address[1]}'; PAGE = B + '/test/training_ui.html'
errors, fails = [], 0
def ok(name, cond):
    global fails
    print(('  ok  ' if cond else 'FAIL  ') + name); fails += 0 if cond else 1
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None)
    ctx = b.new_context(viewport={'width': 1280, 'height': 800}); page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(PAGE); page.evaluate("localStorage.setItem('dart:help-seen','1')"); page.reload()
    rest = lambda i: int(page.locator('.c-rest').nth(i).inner_text())
    mine = lambda: page.wait_for_function("!document.querySelector('.t-bot') && document.querySelector('.c-pad')", timeout=15000)
    def enter(n):
        for ch in str(n): page.click(f'.c-keys [data-k="{ch}"]')
        page.click('.c-keys [data-k="ok"]')
    ok('sieben Computer-Stufen', page.locator('[data-opp]').count() == 7)
    page.screenshot(path=f'{OUT}/t1_einrichtung.png', full_page=True)
    page.click('[data-v="player"]')
    ok('Spieler mit genug Daten, Name maskiert', page.locator('[data-opp]').count() == 2 and 'The <Strawhat>' in page.inner_text('#opps'))
    ok('ohne Auswahl kein Start', page.locator('#go').is_disabled())
    page.click('[data-opp="p1"]'); page.fill('#me', 'Robin'); page.click('[data-set="first"][data-v="a"]'); page.click('[data-set="legs"][data-v="1"]'); page.click('[data-set="start"][data-v="301"]')
    page.screenshot(path=f'{OUT}/t2_spieler.png', full_page=True)
    page.click('#go'); ok('Spiel startet', rest(0) == 301 and rest(1) == 301)
    page.screenshot(path=f'{OUT}/t3_spiel.png')
    enter(179); ok('unmögliche Aufnahme abgelehnt', rest(0) == 301)
    enter(100); ok('eigene Aufnahme', rest(0) == 201)
    page.wait_for_selector('.t-bot'); page.wait_for_timeout(1700); page.screenshot(path=f'{OUT}/t4_gegner.png'); page.click('#fast')
    mine(); ok('Gegner hat geworfen', page.evaluate("JSON.parse(localStorage['dart-training:game']).visits.length") == 2)
    page.click('#undo'); ok('Rückgängig nimmt beide Aufnahmen zurück', rest(0) == 301 and rest(1) == 301)
    enter(100); page.wait_for_selector('.t-bot'); page.reload(); mine()
    ok('Neuladen während der Gegner wirft', rest(0) == 201 and page.evaluate("JSON.parse(localStorage['dart-training:game']).visits.length") == 2)
    page.click('[data-mode="dart"]'); page.click('[data-mult="3"]'); page.click('[data-d="20"]'); ok('Eingabe je Dart', rest(0) == 141)
    page.click('#undo'); ok('Dart zurück', rest(0) == 201); page.click('[data-mode="visit"]')
    # Gegner bleibt ungefährlich, damit der Ablauf wiederholbar ist
    page.evaluate("(()=>{const g=JSON.parse(localStorage['dart-training:game']);g.opp.skill={score:400,finish:400};localStorage['dart-training:game']=JSON.stringify(g)})()"); page.reload(); mine()
    enter(161); mine(); ok('Rest 40, Hinweis D20', rest(0) == 40 and 'D20' in page.locator('.c-hint').nth(0).inner_text())
    enter(41); mine(); ok('Überworfen: Rest bleibt', rest(0) == 40)
    enter(40); page.click('[data-darts="2"]'); page.wait_for_selector('text=Gewonnen')
    page.screenshot(path=f'{OUT}/t5_ende.png')
    H = "JSON.parse(localStorage['dart-training:history']||'[]')"
    ok('Verlauf gespeichert', page.evaluate(H + '.length') == 1 and page.evaluate(H + '[0].darts') == 11)
    page.reload(); page.wait_for_selector('text=Gewonnen'); ok('Neuladen zählt nicht doppelt', page.evaluate(H + '.length') == 1)
    page.click('#fix'); ok('Korrektur nimmt Verlauf zurück', page.evaluate(H + '.length') == 0 and rest(0) == 40)
    enter(40); page.click('[data-darts="1"]'); page.click('#setup'); page.wait_for_selector('text=Deine Trainingsspiele')
    page.screenshot(path=f'{OUT}/t6_verlauf.png', full_page=True)
    page.evaluate("sessionStorage.setItem('offline','1')"); page.reload(); page.wait_for_selector('#retry'); ok('ohne Verbindung: Hinweis statt Absturz', page.locator('#go').is_disabled())
    page.click('[data-v="level"]'); ok('Computer geht auch ohne Verbindung', page.locator('#go').is_enabled())
    # komplettes Spiel Computer gegen feste Eingaben bis zum Ende, Anwurf Gegner
    page.click('[data-opp="l7"]'); page.click('[data-set="first"][data-v="b"]'); page.click('#go')
    for _ in range(60):
        page.wait_for_function("document.querySelector('.c-keys') || document.querySelector('.modal-back')", timeout=15000)
        if page.locator('.modal-back').count(): break
        page.click('.c-actions [data-q="0"]')
    ok('Profi gewinnt gegen 0 Punkte', page.locator('text=Diesmal verloren').count() == 1)
    m = b.new_context(viewport={'width': 390, 'height': 800}, is_mobile=True, has_touch=True).new_page()
    m.on('pageerror', lambda e: errors.append(str(e)))
    m.goto(PAGE); m.evaluate("localStorage.setItem('dart:help-seen','1')"); m.reload(); m.screenshot(path=f'{OUT}/t7_handy.png')
    m.click('[data-set="first"][data-v="a"]'); m.click('#go'); m.wait_for_timeout(300); m.screenshot(path=f'{OUT}/t8_handy_spiel.png')
    ok('Handy: nichts läuft seitlich raus', m.evaluate('document.documentElement.scrollWidth <= innerWidth'))
    for n, pg in (('t9_start', page), ('t10_start_handy', m)):
        pg.goto(B + '/index.html'); pg.wait_for_timeout(300); pg.screenshot(path=f'{OUT}/{n}.png', full_page=True)
    ok('Startseite: Turnier und Solo', page.locator('text=Training starten').count() == 1 and page.locator('text=Turnierleitung').count() == 1)
    # Statistik in der Spielerdatenbank
    a = ctx.new_page(); a.on('pageerror', lambda e: errors.append(str(e)))
    a.goto(B + '/test/admin_ui.html#/spieler'); a.wait_for_selector('h1:has-text("Spieler")')
    for n in ('Anna Beispiel', 'Ben Muster'):
        a.click('#add'); a.fill('[name=name]', n); a.click('.modal [type=submit]'); a.wait_for_selector(f'td:has-text("{n}")')
    a.screenshot(path=f'{OUT}/t11_spielerliste.png')
    a.click('tr:has-text("Anna Beispiel") a:has-text("Statistik")'); a.wait_for_selector('.stat-tiles')
    t = a.inner_text('.stat-tiles')
    ok('Statistik: Average, Checkquote', '115,6' in t and '50,0 %' in t and '1 / 1' in t)
    a.screenshot(path=f'{OUT}/t12_statistik.png', full_page=True)
    a.select_option('#tsel', 'tB'); ok('Turnierfilter: nur Team', 'nur im Team gespielt' in a.inner_text('main'))
    b.close()
ok('keine Skriptfehler ' + str(errors), not errors)
print('FEHLER:' if fails else 'alles gut', fails or ''); raise SystemExit(1 if fails else 0)
