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
    pg.click('[data-tab="baum"]'); pg.wait_for_selector('.rm-list'); ok('Baum: Runden-Ansicht ist Standard', pg.locator('.rm').count() >= 1)
    ok('Baum: aktive Runde vorausgewählt', pg.locator('.chips.rounds button.on').count() == 1)
    pg.fill('[data-tq]', 'Anna'); pg.wait_for_timeout(200)
    ok('Baum: Suche zeigt nur Spiele des Spielers', pg.locator('.rm').count() >= 1 and all('Anna' in t for t in pg.locator('.rm').all_inner_texts()))
    ok('Baum: Suchfeld behält Fokus', pg.evaluate("document.activeElement.matches('[data-tq]')"))
    ok('Baum: offenes Spiel zeigt nächsten Gegner', pg.locator('.rm-next').count() >= 1)
    pg.fill('[data-tq]', '')
    pg.click('[data-tview="baum"]'); pg.wait_for_selector('.bracket'); ok('Baum: Gesamtbaum mit Größenregler', pg.locator('[data-tzoom]').count() == 1)
    pg.screenshot(path=f'{OUT}/l4_baum.png', full_page=True)
    pg.click('[data-tab="ergebnisse"]'); pg.wait_for_selector('.li.res'); ok('Ergebnisse', pg.locator('.li.res').count() == 7)
    pg.screenshot(path=f'{OUT}/l3_ergebnisse.png', full_page=True)
    pg.locator('.li.res[data-sum]').first.click(); pg.wait_for_selector('.ms-head')
    txt = pg.inner_text('.ms')
    ok('Spielzusammenfassung aus Ergebnissen', 'Ø 3 Darts' in txt or 'keine Wurfdaten' in txt)
    pg.screenshot(path=f'{OUT}/l4_zusammenfassung.png')
    pg.click('.modal button:has-text("Schließen")')
    pg.click('[data-tab="baum"]'); pg.wait_for_selector('.bracket')
    pg.locator('.br-match.st-done[data-match]').first.click(); pg.wait_for_selector('.ms-head')
    ok('Spielzusammenfassung aus dem Turnierbaum', pg.locator('.ms-head').count() == 1)
    pg.click('.modal button:has-text("Schließen")')
    pg.click('[data-tview="runden"]'); pg.locator('.rm.done').first.click(); pg.wait_for_selector('.ms-head')
    ok('Spielzusammenfassung aus der Runden-Ansicht', pg.locator('.ms-head').count() == 1)
    pg.click('.modal button:has-text("Schließen")')

    # Mein Spieler
    pg.click('[data-tab="spieler"]'); pg.wait_for_selector('[data-my]')
    pg.select_option('[data-my]', label='Chris'); pg.wait_for_selector('.my-head')
    nx = pg.inner_text('.my-next')
    ok('Mein Spieler: nächstes Spiel läuft, Gegner', 'Läuft gerade' in nx and 'Die Doppelpacker' in nx)
    ok('Mein Spieler: Wege bei Sieg/Niederlage mit möglichem Gegner', 'Bei Sieg' in nx and 'Gabi' in nx and 'Bei Niederlage' in nx and 'Ines' in nx)
    ok('Mein Spieler: alle Spiele, eigener Name markiert', pg.locator('.rm-list .rm-row.hit').count() >= 1)
    pg.locator('[data-opp]').first.click(); pg.wait_for_selector('.my-cmp')
    ok('Mein Spieler: Gegner-Statistik im Vergleich', pg.locator('.my-cmp tbody tr').count() == 9)
    pg.click('.modal button:has-text("Schließen")')
    pg.reload(); pg.wait_for_selector('.my-head')
    ok('Mein Spieler: Auswahl bleibt gespeichert', pg.inner_text('.my-head b') == 'Chris')
    pg.click('[data-tab="statistik"]'); pg.wait_for_selector('.rank')
    ok('Statistik am Handy: alle Startplätze', pg.locator('.rank li:not(.rank-sep)').count() == 12)
    # Alle Scheiben auf einen Blick (8 Scheiben)
    for mode, sel in [('wall', '.w-tile'), ('table', '.t-rows .t-row'), ('spot', '.s-row'), ('band', '.b-tile')]:
        pg = newpage(1920, 1080); pg.goto(f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=tv&big=1&mode={mode}'); pg.wait_for_selector(sel)
        ok(f'{mode}: eine Kachel/Zeile je Scheibe', pg.locator(sel).count() == 8)
        pg.wait_for_timeout(800)   # Einblenden (Spotlight) abwarten
        txt = pg.inner_text('.h-main')
        ok(f'{mode}: aufgerufenes Spiel mit Scheibe und „Jetzt an die Scheibe“', 'Jetzt an die Scheibe'.upper() in txt.upper() and ('aufgerufen' in txt.lower()))
        ok(f'{mode}: nichts ragt aus dem Bildschirm', pg.evaluate("document.documentElement.scrollHeight <= innerHeight + 1 && [...document.querySelectorAll('.h-main *')].every(e => e.getBoundingClientRect().bottom <= innerHeight + 1)"))
        pg.screenshot(path=f'{OUT}/w_{mode}.png')
    pg = newpage(1920, 1080); pg.goto(f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=tv&big=1&mode=table&sec=3'); pg.wait_for_selector('.t-rank')
    t1 = pg.inner_text('.t-rank .wc-h'); pg.wait_for_timeout(3600); t2 = pg.inner_text('.t-rank .wc-h')
    ok(f'Anzeigetafel: Rangliste wechselt ({t1} → {t2})', t1 != t2 and pg.locator('.t-rows .t-row').count() == 8)
    # QR-Code in jeder Ansicht gleich groß, und er verdeckt keinen Text
    sizes = {}
    for mode in ['auto', 'queue', 'stats', 'wall', 'table', 'spot', 'band']:
        pg = newpage(1920, 1080); pg.goto(f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=tv&big=1&mode={mode}'); pg.wait_for_selector('.h-qr svg'); pg.wait_for_timeout(800)
        sizes[mode] = pg.evaluate("(() => { const r = document.querySelector('.h-qr').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })()")
        hidden = pg.evaluate("""(() => { const q = document.querySelector('.h-qr').getBoundingClientRect();
          return [...document.querySelectorAll('.h-main *')].filter(e => e.children.length === 0 && e.textContent.trim() && !e.closest('.b-run')).filter(e => { const r = e.getBoundingClientRect();
            return r.width && r.right > q.left + 2 && r.left < q.right - 2 && r.bottom > q.top + 2 && r.top < q.bottom - 2; }).map(e => e.textContent.trim().slice(0, 20)); })()""")
        ok(f'QR-Code verdeckt nichts ({mode}) {hidden}', not hidden)
        pg.screenshot(path=f'{OUT}/qr_{mode}.png')
    bandv = {k: v for k, v in sizes.items() if k in ('spot', 'band')}; rest = {k: v for k, v in sizes.items() if k not in bandv}
    ok(f'QR-Code je Ansichtsart gleich groß, in den Laufband-Ansichten größer {sizes}', len(set(map(tuple, bandv.values()))) == 1 and len(set(map(tuple, rest.values()))) == 1 and bandv['spot'][0] > rest['wall'][0])
    pg = newpage(1920, 1080); pg.goto(f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=tv&big=1&mode=spot'); pg.wait_for_selector('.h-qr svg'); pg.wait_for_timeout(800)
    flush = pg.evaluate("(() => { const r = q => document.querySelector(q).getBoundingClientRect(), q = r('.h-qr'), c = r('.b-calls'), t = r('.b-tick'); return Math.abs(q.top - c.top) < 1.5 && Math.abs(q.bottom - t.bottom) < 1.5 && Math.abs(q.left - c.right) < 1.5 && Math.abs(c.bottom - t.top) < 1.5; })()")
    ok('Spotlight: QR-Feld schließt bündig an beide Bänder an', flush)
    ok('Spotlight: Verlauf des Legs für beide Spieler', pg.locator('.s-main .h-histrow').count() == 2 and pg.locator('.s-main .h-chip:not(.empty)').count() >= 2)
    pg = newpage(1920, 1080); pg.goto(f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=tv&big=1&mode=band'); pg.wait_for_selector('.b-run')
    ok('Laufband: 180er und Ergebnisse im Ticker', '180!' in pg.inner_text('.b-run') and 'Ergebnis' in pg.inner_text('.b-run'))
    pg = newpage(1920, 1080); pg.goto(f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=tv&big=1&flow=wall:5,ranks:5'); pg.wait_for_selector('.h-main')
    ok('Turnierbetrieb: Scheibenwand als Folie über die ganze Breite', pg.locator('.w-tile').count() == 8 and pg.locator('.h-right').count() == 0)
    # Vor dem Turnierstart: keine Paarungen am Handy und auf dem TV (außer Auslosungs-Show)
    pg = newpage(390, 844); pg.goto(f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=live&prestart=1'); pg.wait_for_selector('.pre-card')
    ok('Handy vor dem Start: nur „Gleich geht\'s los“, keine Spiele, keine Reiter', pg.locator('.rm, .bracket, .lv-tabs, [data-match]').count() == 0 and 'gegen' not in pg.inner_text('body'))
    ok('Handy vor dem Start: Startplätze sichtbar', pg.locator('.pre-list span').count() >= 10)
    for mode in ['auto', 'wall', 'queue', 'band']:
        pg = newpage(1920, 1080); pg.goto(f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=tv&big=1&prestart=1&mode={mode}'); pg.wait_for_selector('.h-wait')
        ok(f'TV vor dem Start ({mode}): Wartebild statt Paarungen', pg.locator('.w-tile, .b-tile, .h-card, .wc-call, .h-q').count() == 0 and 'Auslosung wird gleich gezeigt' in pg.inner_text('body'))
    pg = newpage(1920, 1080); pg.goto(f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=tv&big=1&prestart=1&mode=draw'); pg.wait_for_selector('.dr-main')
    ok('TV vor dem Start: Auslosungs-Show funktioniert', True)
    base = f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=tv'
    tv = newpage(1920, 1080)
    tv.goto(base + '&sec=6'); tv.wait_for_selector('.h-split'); tv.wait_for_timeout(500)
    ok('Halle Turnierbetrieb: laufendes Spiel links, Aufrufe rechts', tv.locator('.h-left .h-card').count() >= 1 and tv.locator('.h-right .h-call').count() >= 1)
    tv.screenshot(path=f'{OUT}/h1_betrieb.png')
    seen_tree = False
    for _ in range(4):
        tv.wait_for_timeout(6200); seen_tree = seen_tree or tv.locator('.rl, .bracket').count() > 0
    ok('Halle Turnierbetrieb: kein Turnierbaum mehr im Wechsel', not seen_tree)
    ok('Halle Turnierbetrieb: „An die Scheibe“ durchgehend sichtbar', tv.locator('.h-right .h-title:has-text("An die Scheibe")').count() == 1)
    tv.screenshot(path=f'{OUT}/h2_wechsel.png')
    pg = newpage(1920, 1080); pg.goto(base + '&mode=auto2&sec=6'); pg.wait_for_selector('.h-split'); pg.wait_for_timeout(400)
    titles = []
    for _ in range(7):
        titles.append(pg.inner_text('.h-left .h-title').split('\n')[0]); pg.wait_for_timeout(6050)
    ok('Turnierbetrieb 2: Scheibe für Scheibe', any(t.startswith('Scheibe') for t in titles))
    ok('Turnierbetrieb 2: alle Spiele kompakt', any(t.startswith('Alle laufenden Spiele') for t in titles))
    ok('Turnierbetrieb 2: Ranglisten', any(t.startswith('Ranglisten') for t in titles))
    ok('Turnierbetrieb 2: „An die Scheibe“ durchgehend', pg.locator('.h-right .h-title:has-text("An die Scheibe")').count() == 1)
    # Abfolge aus der Turnierleitung: nur „Alle kompakt“ (5 s) und „Letzte Ergebnisse“ (8 s), eigene Dauer je Ansicht
    pg = newpage(1920, 1080); pg.goto(f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=tv&flow=all:5,results:8'); pg.wait_for_selector('.h-split')
    seq = []
    import time; t0 = time.time()
    while time.time() - t0 < 24:
        tt = pg.inner_text('.h-left .h-title').split('\n')[0]
        if not seq or seq[-1][0] != tt: seq.append((tt, round(time.time() - t0, 1)))
        pg.wait_for_timeout(250)
    names_seen = [x[0] for x in seq]
    ok('Turnierbetrieb: nur gewählte Ansichten', set(n.split(' ')[0] for n in names_seen) <= {'Alle', 'Zuletzt'} and len(set(names_seen)) == 2)
    dur = [round(seq[i + 1][1] - seq[i][1]) for i in range(len(seq) - 1)]
    ok(f'Turnierbetrieb: Dauer je Ansicht ({seq})', any(names_seen[i].startswith('Zuletzt') and 7 <= dur[i] <= 9 for i in range(len(dur))) and any(names_seen[i].startswith('Alle') and 4 <= dur[i] <= 6 for i in range(len(dur))))
    for mode, sel, name in [('queue', '.h-split.q', 'h3_warteschlange'), ('stage', '.h-stage', 'h4_buehne'), ('stats', '.h-ranks', 'h5_ranglisten')]:
        pg = newpage(1920, 1080); pg.goto(base + '&mode=' + mode); pg.wait_for_selector(sel); pg.wait_for_timeout(500)
        pg.screenshot(path=f'{OUT}/{name}.png'); ok('Halle: ' + mode, True)
    pg = newpage(1920, 1080); pg.goto(base + '&msg=Pause%20bis%2020%3A30'); pg.wait_for_selector('.h-big.msg'); pg.wait_for_timeout(400)
    ok('Halle: Ansage per Fernsteuerung', 'Pause bis 20:30' in pg.inner_text('.h-big.msg')); pg.screenshot(path=f'{OUT}/h6_ansage.png')
    # Wartebildschirm ohne Turnierbaum, Darstellung je Turnier
    pg = newpage(1920, 1080); pg.goto(base + '&empty=1'); pg.wait_for_selector('.h-wait')
    ok('Halle: Wartebildschirm sagt, dass noch kein Turnierbaum existiert', 'noch kein Turnierbaum' in pg.inner_text('.h-wait-info'))
    pg = newpage(1920, 1080); pg.goto(base + '&theme=rot&logo=1'); pg.wait_for_selector('.h-card'); pg.wait_for_timeout(400)
    ok('Halle: Farbpalette angewendet', pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--brand').trim()").upper() == '#D3121C')
    ok('Halle: eigenes Logo statt Dartscheibe', pg.evaluate("document.documentElement.classList.contains('has-logo')"))
    pg = newpage(390, 844); pg.goto(f'http://127.0.0.1:{port}/test/live_ui.html?t=T1&page=live&theme=hell'); pg.wait_for_selector('.lv-head')
    ok('Live: helle Palette', pg.evaluate("getComputedStyle(document.documentElement).colorScheme") == 'light')
    b.close()
ok('keine JavaScript-Fehler', not errors)
for e in errors: print('   ', e)
sys.exit(1 if fails else 0)
