"""Oberflächentest der Turnierleitung mit der Attrappe (test/mockdb.js).
Start: python3 test/ui_admin_test.py  (braucht Playwright + Chrome; startet selbst einen lokalen Server)
Optional: QR_LIB=/pfad/zu/qrcode.js, damit die QR-Bibliothek ohne Internet geladen wird.
"""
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
    page = b.new_page(viewport={'width': int(os.environ.get('ADMIN_W', 1280)), 'height': 900})
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    if QR:
        page.route('**/qrcode-generator@1.4.4/qrcode.js', lambda r: r.fulfill(path=QR, content_type='application/javascript'))
    page.goto(f'http://127.0.0.1:{port}/test/admin_ui.html')
    page.wait_for_selector('text=Turniere')

    # Spieler vorab (schneller als 14 Dialoge)
    page.evaluate("""async () => { for (const n of ['Anna','Ben','Chris','Dani','Emil','Fritz','Gabi','Hans','Ines','Jonas','Kai','Lena','Max','Nina'])
        await window.__DART_DB__.savePlayer({name: n, nickname: n === 'Max' ? 'The Hammer' : ''});
      for (const n of ['Test Anton','Test Berta','Test Carlo']) await window.__DART_DB__.savePlayer({name: n, is_test: true}); }""")
    # Spieler-Ansicht
    page.click('a.tab:has-text("Spieler")'); page.wait_for_selector('td:has-text("Nina")')
    page.click('#add'); page.fill('.modal [name=name]', 'Otto'); page.fill('.modal [name=walkon_song]', 'Eye of the Tiger'); page.click('.modal button:has-text("Speichern")')
    page.wait_for_selector('td:has-text("Otto")'); ok('Spieler anlegen', True)
    page.screenshot(path=f'{OUT}/1_spieler.png')

    # Turnier anlegen
    page.click('a.tab:has-text("Turniere")'); page.click('#new')
    page.click('.modal button:has-text("Anlegen")')
    ok('Turnier ohne Passwort abgelehnt', 'mindestens 6' in page.inner_text('.modal [data-err]'))
    page.fill('.modal [name=pw]', 'turnier26'); page.click('.modal button:has-text("Anlegen")')
    page.wait_for_selector('#sf'); ok('Turnier angelegt, Einstellungen offen', True)
    code = page.inner_text('#codechip b').replace('-', ''); ok('Turnier-ID angezeigt', len(code) == 6)
    page.select_option('#sf [name=seeding]', 'manual'); page.click('#sf button:has-text("Speichern")')
    page.wait_for_timeout(200)

    # Startplätze: 11 Einzelspieler + 1 Team
    page.click('.subtabs a:has-text("Startplätze")'); page.wait_for_selector('#addS')
    page.click('#addS'); page.wait_for_selector('.picklist input')
    boxes = page.query_selector_all('.picklist input')
    for bx in boxes[:11]: bx.check()
    page.click('.modal button:has-text("Hinzufügen")'); page.wait_for_selector('td:has-text("Anna")')
    page.click('#addT'); page.fill('.modal [name=tname]', 'Die Doppelpacker')
    page.query_selector_all('.picklist input')[0].check(); page.query_selector_all('.picklist input')[1].check()
    page.click('.modal button:has-text("Team anlegen")'); page.wait_for_selector('td:has-text("Die Doppelpacker")')
    ok('12 Startplätze', page.locator('tbody tr').count() == 12)
    # Einzelspieler bearbeiten: Spitzname ergänzen → Name im Turnier folgt
    page.click('[data-ename] >> nth=0'); page.wait_for_selector('.modal [name=nick]')
    page.fill('.modal [name=nick]', 'Die Kanone'); ok('Name im Turnier folgt dem Spitznamen', page.input_value('.modal [name=ename]') == 'Die Kanone')
    page.click('.modal button:has-text("Speichern")'); page.wait_for_selector('td b:has-text("Die Kanone")')
    ok('Startplatz umbenannt, Spitzname beim Spieler gespeichert', page.evaluate("window.__DART_DB__.listPlayers().then(l => l.some(p => p.nickname === 'Die Kanone'))"))
    page.click('[data-ename] >> nth=0'); page.wait_for_selector('.modal [name=nick]'); page.fill('.modal [name=nick]', '')
    page.click('.modal [data-usename]'); page.click('.modal button:has-text("Speichern")'); page.wait_for_selector('td b:has-text("Anna")')
    page.fill('[data-seed] >> nth=0', '1'); page.locator('[data-seed] >> nth=0').dispatch_event('change')
    page.fill('[data-seed] >> nth=1', '2'); page.locator('[data-seed] >> nth=1').dispatch_event('change')
    page.click('#ciAll'); page.wait_for_timeout(200)
    ok('alle eingecheckt', '12</b> eingecheckt' in page.inner_html('#sec'))
    page.screenshot(path=f'{OUT}/2_startplaetze.png', full_page=True)

    # Scheiben
    page.click('.subtabs a:has-text("Scheiben")'); page.fill('#cnt', '4'); page.click('#mk')
    page.wait_for_selector('text=Scheibe 4'); page.wait_for_timeout(800 if QR else 100)
    ok('4 Scheiben', page.locator('.board-card').count() == 4)
    if QR: ok('QR-Codes gezeichnet', page.locator('.qr svg').count() == 5)
    page.screenshot(path=f'{OUT}/3_scheiben.png', full_page=True)

    # Auslosung
    page.click('.subtabs a:has-text("Auslosung")'); page.click('#draw'); page.wait_for_selector('.bracket')
    ok('Vorschau mit Gesetzten', page.locator('.seed').count() >= 2)
    page.select_option('[data-fl="GF1"]', '5'); page.wait_for_selector('text=Best of 9 Legs')
    page.screenshot(path=f'{OUT}/4_vorschau.png', full_page=True)
    page.click('#commit'); page.click('.modal button:has-text("Festschreiben")')
    page.wait_for_selector('#start'); ok('Baum festgeschrieben', True)
    page.click('.subtabs >> text=Startplätze'); page.wait_for_selector('text=Startplätze sind gesperrt')
    ok('Gesperrte Startplätze: nur noch „Name ändern“, kein Entfernen', page.locator('.tbl thead th').count() == page.locator('.tbl tbody tr:first-child td').count()
       and page.locator('[data-ename]:has-text("Name ändern")').count() == 12 and page.locator('[data-del]').count() == 0 and page.locator('[data-team]').count() == 0)
    page.click('[data-ename] >> nth=0'); page.wait_for_selector('.modal [name=ename]')
    ok('Name ändern nach dem Auslosen: Hinweis, dass Spiele bleiben', 'Spiele und Ergebnisse bleiben' in page.inner_text('.modal'))
    page.click('.modal button:has-text("Abbrechen")')
    page.screenshot(path=f'{OUT}/2b_startplaetze_gesperrt.png', full_page=True)
    page.click('.subtabs >> text=Auslosung'); page.wait_for_selector('#start')
    page.click('#start'); page.wait_for_selector('.modal')
    ok('Start ohne Auslosungs-Show: Warnung', 'Achtung' in page.inner_text('.modal') and page.locator('.modal button:has-text("Trotzdem starten")').count() == 1)
    page.click('.modal button:has-text("Starten")')
    page.wait_for_selector('text=Warteschlange'); ok('Turnier gestartet → Spielbetrieb', True)
    ok('4 Scheiben belegt', page.locator('.board-card.st-queued').count() == 4)
    # Pause (Arzttermin)
    first = page.inner_text('.board-card.st-queued >> nth=0 >> b >> nth=1').strip(); print('   (pausiere', first, ')')
    page.click('#pauseAdd'); page.select_option('.modal [name=e]', label=first)
    page.click('.modal button:has-text("Pausieren")'); page.wait_for_selector('.badge.pause')
    ok('Pause: Spiel von der Scheibe genommen', first not in ' '.join(page.locator('.board-card').all_inner_texts()) and 'nur Spiele mit pausierten Spielern' in page.inner_text('.boards'))
    ok('Pause: Spiel in der Warteschlange markiert', page.locator('tr.paused').count() == 1)
    page.screenshot(path=f'{OUT}/5d_pause.png', full_page=True)
    page.click('[data-back]'); page.wait_for_selector('text=Zurückgemeldet')
    ok('Pause: zurückgemeldet', page.locator('.badge.pause').count() == 0)
    # Scheibe deaktivieren → aufgerufenes Spiel zurück in die Warteschlange
    page.click('.subtabs >> text=Scheiben'); page.wait_for_selector('[data-act]')
    page.click('[data-act] >> nth=0'); page.wait_for_selector('text=zurück in der Warteschlange')
    page.click('.subtabs >> text=Spielbetrieb'); page.wait_for_selector('#assign')
    ok('Scheibe deaktiviert: Spiel zurück in der Warteschlange', page.locator('.board-card').count() == 3 and page.locator('#pauseAdd').count() == 1
       and 'Warteschlange (1)' in page.inner_text('body'))
    page.click('.subtabs >> text=Scheiben'); page.wait_for_selector('[data-act]')
    page.click('[data-act] >> nth=0'); page.wait_for_selector('text=Scheibe 1 aktiv')
    page.click('.subtabs >> text=Spielbetrieb'); page.wait_for_selector('#assign')
    ok('Scheibe wieder aktiv: bekommt sofort das Spiel', page.locator('.board-card.st-queued').count() == 4)
    page.screenshot(path=f'{OUT}/5_spielbetrieb.png', full_page=True)

    # Hallen-Bildschirm steuern
    page.click('.subtabs a:has-text("Hallen-Bildschirm")'); page.wait_for_selector('.screen-modes')
    page.click('.screen-btn[data-mode="stage"]'); page.wait_for_selector('#stm')
    page.select_option('#stm', index=1); page.wait_for_timeout(150)
    ok('Bühne mit gewähltem Spiel', page.evaluate("window.__DART_DB__.listTournaments().then(l => l.find(t => t.screen && t.screen.mode === 'stage' && t.screen.match) ? 1 : 0)") == 1)
    page.click('.screen-btn[data-mode="message"]'); page.wait_for_selector('#mtx')
    page.click('[data-pre="Siegerehrung"]'); page.click('#msave'); page.wait_for_timeout(150)
    ok('Ansage gesetzt', page.evaluate("window.__DART_DB__.listTournaments().then(l => l.some(t => t.screen && t.screen.text === 'Siegerehrung') ? 1 : 0)") == 1)
    page.screenshot(path=f'{OUT}/5b_halle_steuerung.png', full_page=True)
    page.check('[data-rank="n140"]'); page.wait_for_timeout(200)
    page.click('.screen-btn[data-mode="auto"]'); page.wait_for_selector('.flow-row')
    scr = page.evaluate("window.__DART_DB__.listTournaments().then(l => l.find(t => t.screen && t.screen.mode === 'auto').screen)")
    ok('Ranglisten-Auswahl bleibt beim Umschalten erhalten', scr['ranks'] == ['average', 'n180', 'finishes', 'n140'])
    ok('Turnierbetrieb: 7 Ansichten zur Auswahl', page.locator('.flow-row').count() == 7)
    ok('Bildschirm-Ansichten in 3 Gruppen', page.locator('.mode-group').count() == 3 and page.locator('.screen-btn').count() == 10)
    page.check('[data-fon="1"]'); page.wait_for_timeout(200)          # Scheibe für Scheibe an
    page.fill('[data-fsec="1"]', '8'); page.dispatch_event('[data-fsec="1"]', 'change'); page.wait_for_timeout(200)
    page.click('[data-fup="1"]'); page.wait_for_timeout(250)          # nach oben
    scr = page.evaluate("window.__DART_DB__.listTournaments().then(l => l.find(t => t.screen && t.screen.mode === 'auto').screen)")
    ok('Turnierbetrieb: Abfolge gespeichert (an, Sekunden, Reihenfolge)', scr['flow'][0] == {'k': 'boards', 'on': True, 'sec': 8} and scr['flow'][1]['k'] == 'live')
    ok('Turnierbetrieb: Ablauf-Zusammenfassung', 'Scheibe für Scheibe (8 s je Scheibe) → Laufende Spiele' in page.inner_text('#flowSum'))
    page.uncheck('[data-fon="0"]'); page.uncheck('[data-fon="1"]'); page.wait_for_timeout(200)
    page.click('[data-fon="3"]'); page.wait_for_timeout(200)          # letzte Ansicht lässt sich nicht abwählen
    ok('Turnierbetrieb: mindestens eine Ansicht bleibt', page.locator('[data-fon]:checked').count() == 1)
    page.screenshot(path=f'{OUT}/5d_turnierbetrieb_ablauf.png', full_page=True)
    page.check('[data-fon="0"]'); page.check('[data-fon="3"]'); page.wait_for_timeout(200)
    page.click('.screen-btn[data-mode="queue"]'); page.wait_for_timeout(200)
    scr = page.evaluate("window.__DART_DB__.listTournaments().then(l => l.find(t => t.screen && t.screen.mode === 'queue').screen)")
    ok('Turnierbetrieb: Abfolge bleibt beim Umschalten erhalten', scr['flow'][0]['k'] == 'boards' and scr['flow'][0]['sec'] == 8)
    page.click('.screen-btn[data-mode="draw"]'); page.wait_for_selector('#dNext')
    page.click('#dNext'); page.wait_for_selector('text=1 von 8 Paarungen')
    ok('Auslosungs-Show: Paarung ziehen', page.evaluate("window.__DART_DB__.listTournaments().then(l => l.find(t => t.screen && t.screen.mode === 'draw').screen.step)") == 1)
    page.click('#dAuto'); page.wait_for_selector('text=läuft automatisch')
    ok('Auslosungs-Show: Automatik zählt mit', '2 von 8' in page.inner_text('#dProg'))
    page.screenshot(path=f'{OUT}/5c_auslosungs_show.png', full_page=True)
    page.click('#dAuto'); page.wait_for_selector('text=Automatisch ablaufen')
    page.click('.screen-btn[data-mode="auto"]'); page.wait_for_timeout(200)
    page.click('.screen-btn[data-mode="auto"]'); page.wait_for_timeout(100)
    page.click('.subtabs a:has-text("Spielbetrieb")'); page.wait_for_selector('text=Warteschlange')

    # Ergebnis von Hand
    page.click('[data-res] >> nth=0'); page.fill('.modal [name=sa]', '2'); page.fill('.modal [name=sb]', '1')
    page.click('.modal button:has-text("Speichern")'); page.wait_for_selector('text=Zuletzt beendet')
    page.wait_for_timeout(200)
    ok('Ergebnis eingetragen', '2:1' in page.inner_html('#sec'))
    # Ergebnis korrigieren: Sieger umdrehen
    page.click('[data-res]:has-text("Korrigieren") >> nth=0'); page.wait_for_selector('text=Ergebnis korrigieren')
    page.check('.modal [name=w][value=b]'); page.fill('.modal [name=sa]', '1'); page.fill('.modal [name=sb]', '2'); page.check('.modal [name=w][value=b]')
    page.click('.modal button:has-text("Korrigieren")'); page.wait_for_timeout(200)
    ok('Ergebnis korrigiert (1:2)', '1:2' in page.inner_html('#sec'))
    # falsches Ergebnis wird abgefangen
    page.click('[data-res] >> nth=0'); page.fill('.modal [name=sa]', '1'); page.fill('.modal [name=sb]', '1'); page.check('.modal [name=w][value=a]')
    page.click('.modal button:has-text("Speichern")'); ok('unmögliches Ergebnis abgelehnt', page.locator('.modal [data-err]').inner_text() != '')
    page.click('.modal button:has-text("Abbrechen")')

    # Rest per Attrappe durchspielen und Ende prüfen
    for _ in range(40):
        btn = page.query_selector('[data-res]:not(:has-text("Korrigieren"))')
        if not btn: break
        btn.click()
        import re
        bo = int(re.search(r'Best of (\d+)', page.inner_text('.modal')).group(1))
        page.fill('.modal [name=sa]', str((bo + 1) // 2)); page.fill('.modal [name=sb]', '0'); page.click('.modal button:has-text("Speichern")')
        page.wait_for_timeout(60)
    ok('Turnier beendet', page.locator('text=Turnier beendet.').count() == 1)
    page.click('.subtabs a:has-text("Auslosung")'); page.wait_for_selector('.bracket')
    page.screenshot(path=f'{OUT}/6_baum_ende.png', full_page=True)
    page.click('[data-tzfit]'); page.wait_for_timeout(200)
    fit = page.evaluate("(() => { const sc = document.querySelector('.tree-scroll'); return [sc.scrollWidth <= sc.clientWidth + 2, +document.querySelector('.tree-zoom').style.zoom]; })()")
    ok(f'Turnierbaum: „Ganzer Baum“ passt ihn in die Breite {fit}', fit[0] and fit[1] <= 1)
    ok('Turnierbaum: Linien auch verkleinert', page.locator('svg.br-lines').count() >= 1)
    page.click('[data-tz100]'); page.wait_for_timeout(100)


    # Spieler löschen & Testspieler
    page.click('a.tab:has-text("Spieler")'); page.wait_for_selector('td:has-text("Nina")')
    ok('Testspieler nicht in der gemeinsamen Liste', page.query_selector('td:has-text("Test Anton")') is None)
    page.click('[data-f=test]'); page.wait_for_selector('td:has-text("Test Anton")')
    ok('Filter Testspieler mit Kennzeichnung', page.locator('.badge.test').count() == 3)
    page.screenshot(path=f'{OUT}/1b_testspieler.png', full_page=True)
    page.click('[data-f=shared]'); page.wait_for_selector('td:has-text("Nina")')
    page.click('tr:has-text("Nina") [data-del]'); page.click('.modal button:has-text("Löschen")')
    page.wait_for_selector('text=Nina gelöscht'); ok('unbenutzten Spieler gelöscht', page.query_selector('td:has-text("Nina")') is None)
    page.click('tr:has-text("Otto") [data-del]'); page.click('.modal button:has-text("Löschen")')
    page.wait_for_selector('.modal:has-text("noch in einem Turnier")')
    ok('eingetragener Spieler wird nicht gelöscht (mit Turniername)', 'Vereins-Dartturnier' in page.inner_text('.modal'))
    page.screenshot(path=f'{OUT}/1c_nicht_geloescht.png')
    page.click('.modal button:has-text("OK")')
    page.click('[data-f=test]'); page.click('#delTests'); page.click('.modal button:has-text("Alle löschen")')
    page.wait_for_selector('text=Keine Testspieler'); ok('alle Testspieler gelöscht', True)

    # Vereins-Code setzen, dann als Organisator ohne Konto ein eigenes Turnier anlegen
    page.set_viewport_size({'width': 1280, 'height': 900})
    page.click('a.tab:has-text("Admins")'); page.fill('#cf [name=code]', 'FCV-2026'); page.click('#cf button')
    page.wait_for_selector('text=festgelegt'); ok('Vereins-Code gesetzt', True)
    page.click('#out'); page.wait_for_selector('.seg')
    page.click('.seg button:has-text("Neues Turnier")')
    page.fill('#f [name=code]', 'falsch'); page.fill('#f [name=name]', 'Spaßturnier'); page.fill('#f [name=p]', 'spass123'); page.fill('#f [name=p2]', 'spass123')
    page.click('#f button.primary'); page.wait_for_selector('.err:has-text("Vereins-Code falsch")'); ok('falscher Vereins-Code abgelehnt', True)
    page.fill('#f [name=code]', 'FCV-2026'); page.fill('#f [name=name]', 'Spaßturnier'); page.fill('#f [name=p]', 'spass123'); page.fill('#f [name=p2]', 'spass123'); page.click('#f button.primary')
    page.wait_for_selector('#sf'); ok('Organisator hat eigenes Turnier', True)
    ok('Organisator sieht keine Spieler-/Admin-Verwaltung', page.locator('a.tab:has-text("Admins")').count() == 0 and page.locator('a.tab:has-text("Spieler")').count() == 0)
    page.click('a.tab:has-text("Meine Turniere")'); page.wait_for_selector('.tcard')
    ok('nur das eigene Turnier sichtbar', page.locator('.tcard').count() == 1)
    page.click('.tcard'); page.click('.subtabs a:has-text("Startplätze")'); page.click('#addS'); page.wait_for_selector('.picklist')
    ok('gemeinsame Spieler auswählbar', page.locator('.picklist input').count() >= 10)
    page.fill('.modal [name=q]', 'Gast Gustav'); page.click('.modal [data-new]')
    page.wait_for_selector('.modal >> nth=1'); page.click('.modal >> nth=1 >> button:has-text("Speichern")')
    page.wait_for_selector('.picklist .badge:has-text("nur dieses Turnier")'); ok('privater Spieler angelegt', True)
    page.click('.modal button:has-text("Hinzufügen")'); page.wait_for_selector('td:has-text("Gast Gustav")')
    page.click('#addS'); page.wait_for_selector('.picklist'); page.fill('.modal [name=q]', 'Max'); page.wait_for_timeout(100)
    page.locator('.picklist input').first.check(); page.click('.modal button:has-text("Hinzufügen")'); page.wait_for_selector('td b:has-text("The Hammer")')
    ok('Einzelspieler mit Spitzname: Startplatz heißt wie der Spitzname', page.locator('td b', has_text='The Hammer').count() == 1)
    page.click('.subtabs a:has-text("Einstellungen")'); page.wait_for_selector('#pwstate:has-text("vergeben")')
    page.click('#del'); page.fill('.modal [name=n]', 'falsch'); page.click('.modal button:has-text("Endgültig löschen")')
    ok('Löschen nur mit richtigem Namen', page.locator('.modal [data-err]').inner_text() != '')
    page.fill('.modal [name=n]', 'Spaßturnier'); page.click('.modal button:has-text("Endgültig löschen")')
    page.wait_for_selector('.seg'); ok('nach Löschen des einzigen Turniers zurück zum Start', True)
    # Vereinsturnier mit Turnier-ID + Passwort öffnen
    ok('keine Turnierliste mehr sichtbar', page.locator('#f select').count() == 0)
    page.fill('#f [name=t]', code.lower()); page.fill('#f [name=p]', 'falsch1'); page.click('#f button.primary'); page.wait_for_selector('.err:has-text("Passwort falsch")')
    page.fill('#f [name=t]', code[:3].lower() + '-' + code[3:]); page.fill('#f [name=p]', 'turnier26'); page.click('#f button.primary'); page.wait_for_selector('.subtabs')
    ok('Turnier mit Passwort geöffnet', True)
    page.click('.subtabs a:has-text("Einstellungen")'); page.wait_for_selector('#design')
    ok('Helfer: kein Turnier löschen, kein Passwort ändern', page.locator('#del').count() == 0 and page.locator('#pwf [name=p]').count() == 0)
    page.click('.subtabs a:has-text("Startplätze")')
    page.screenshot(path=f'{OUT}/8_turnierleitung_ohne_konto.png', full_page=True)
    page.click('#out'); page.click('.modal button:has-text("Abmelden")'); page.wait_for_selector('.seg')
    page.screenshot(path=f'{OUT}/9_start.png')
    page.click('.seg button:has-text("Admin")'); page.fill('#f [name=u]', 'robin'); page.fill('#f [name=p]', 'geheim123'); page.click('#f button.primary')
    page.wait_for_selector('a.tab:has-text("Admins")'); ok('Admin-Anmeldung', True)

    # Handy-Breite
    page.set_viewport_size({'width': 390, 'height': 844}); page.click('.tcard'); page.click('.subtabs a:has-text("Startplätze")'); page.wait_for_timeout(200)
    page.screenshot(path=f'{OUT}/7_mobil.png', full_page=True)
    b.close()

errs = [e for e in errors if 'qrcode' not in e.lower() or not QR]
ok('keine JavaScript-Fehler', not errs)
for e in errs: print('   ', e)
sys.exit(1 if fails else 0)
