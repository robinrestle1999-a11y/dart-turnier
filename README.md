# Dart-Turnier

Web-App für das interne Dart-Turnier des Vereins: Turnierplanung (Modus, Startplätze, Auslosung),
Score-Erfassung je Scheibe über QR-Code, Live-Ansicht, TV-Ansicht und Statistiken.

Technik wie beim Festhelfer: statische Dateien ohne Build-Schritt, Supabase (Datenbank, Login, Echtzeit), Vercel, GitHub.

## Rollen

> Seit Migration 003: Zugang je Turnier per **Turnier-Passwort**, neue Turniere mit **Vereins-Code** (siehe unten).

| Wer | Zugang | Darf |
|---|---|---|
| **Gesamt-Admin** | `/admin.html` › Admin, Benutzername + Passwort | alles: alle Turniere, Spielerdatenbank, Vereins-Code, Admins |
| **Turnierleitung** | `/admin.html` › Turnier öffnen, **Turnier-Passwort** (ohne Konto) | nur dieses Turnier; Spieler aus der gemeinsamen Datenbank auswählen, eigene (private) Spieler anlegen |
| **Organisator neuer Turniere** | `/admin.html` › Neues Turnier, **Vereins-Code** | legt ein Turnier an und vergibt dessen Passwort |
| **Counter** | QR-Code an der Scheibe (geheimer Token), kein Login | nur Spiele *dieser* Scheibe zählen |
| **Besucher** | QR-Code / Link, kein Login | Live-Ansicht, Turnierbaum, Statistik lesen |

Es werden **keine E-Mails** verschickt. Admins legen neue Admins selbst an und setzen Passwörter zurück.

## Stand

| Baustein | Stand |
|---|---|
| Turnierlogik K.O. / Doppel-K.O. (Freilose, Loser-Bracket, Grand Final mit Reset, Spielreihenfolge) | ✅ mit Tests |
| X01-Regeln, Checkout-Wege 2–170, Spielstand mit Legs/Sätzen, Statistik | ✅ mit Tests |
| Datenbank: Tabellen, Zugriffsregeln, Counter-Funktionen, Fortschreiben im Baum, Scheiben-Warteschlange | ✅ mit Tests |
| Admin-Anmeldung und Admin-Verwaltung | ✅ |
| Spieler, Turniere, Startplätze (Einzel/Team), Check-in, Setzliste | ✅ |
| Scheiben mit QR-Codes und Druckansicht | ✅ |
| Auslosung mit Vorschau, Turnierbaum, Formate je Runde, Turnierstart | ✅ |
| Spielbetrieb: Scheibenbelegung, Warteschlange, Ergebnis von Hand / kampflos | ✅ |
| Beendetes Spiel korrigieren oder wieder öffnen (solange Folgespiele nicht begonnen haben) | ✅ |
| Counter: Anwurf, Score-Tastatur, Checkout-Hinweise, Bust, Rückgängig, Spielende bestätigen | ✅ |
| Counter: Eingabe je Dart als Rechenhilfe (vor jedem Spiel wählbar, gesendet wird die Aufnahme) | ✅ |
| Counter: Offline-Absicherung (lokal speichern, nachsenden, Neuladen ohne Netz), Bildschirm bleibt an, Hinweis bei zweitem Gerät | ✅ |
| Live-Ansicht mobil: alle Scheiben / eine Scheibe, Turnierbaum, Statistik, Ergebnisse, Endstand | ✅ |
| Hallen-Bildschirm (80", 5–15 m): Turnierbetrieb (Ansichten, Reihenfolge und Anzeigedauer wählbar), Warteschlange, Bühne/Finale, Ranglisten, Ansage – ferngesteuert aus der Turnierleitung | ✅ |

## Aufbau

```
index.html, admin.html, counter.html, live.html, tv.html, training.html   Seiten
sw.js                           Service Worker (Counter startet auch ohne Netz)
css/base.css                    Gestaltung
js/config.js                    ← Supabase-Adresse und öffentlicher Schlüssel eintragen
js/db.js                        Datenzugriff
js/admin.js                     Turnierleitung
js/engine/bracket.js            Turnierbäume (K.O., Doppel-K.O.), Formatvorlage
js/engine/x01.js                501-Regeln, Checkouts, Spielstand, Statistik
supabase/migrations/            Datenbank, Zugriffsregeln, Funktionen
supabase/functions/admin-users  Admin-Zugänge anlegen/zurücksetzen/sperren
test/                           Tests (Logik mit Node, Datenbank mit lokalem Postgres)
```

## Formatvorlage (Doppel-K.O.)

„first to“ = so viele Legs braucht man zum Sieg. Jede Runde lässt sich vor und während des Turniers ändern;
Spiele, die schon laufen oder beendet sind, behalten ihr Format.

| Runde | Format |
|---|---|
| WB-Runde 1, Achtelfinale (mehr als 4 Spiele) | Best of 3 Legs |
| WB-Viertelfinale, Halbfinale, Finale | Best of 5 Legs |
| LB-Runden bis vor das LB-Halbfinale | Best of 3 Legs |
| letzte zwei LB-Runden | Best of 5 Legs |
| Grand Final (und ggf. Entscheidungsspiel) | Best of 7 Legs |

---

## Einrichtung (einmalig, ca. 30 Minuten)

> **Stand 11.12.2026:** Projekt `dart-turnier` (Frankfurt) ist angelegt, Schritte 1, 4 und 5 sind erledigt.
> Offen: Schritt 2 (Anmeldung einstellen), Schritt 3 (erster Admin), Schritt 6 (Vercel), Schritt 7 (Secrets).

### 1. Supabase-Projekt anlegen
1. Im Supabase-Dashboard **New project**, Name `dart-turnier`, Region **Central EU (Frankfurt)**.
   (Kostenloser Plan: höchstens 2 aktive Projekte – ggf. ein anderes pausieren.)
2. **SQL Editor › New query**: alle Dateien aus `supabase/migrations/` der Reihe nach einfügen und **Run** (001, 002, 003 …).

### 2. Anmeldung einstellen
1. **Authentication › Sign In / Providers**:
   - *Allow new users to sign up*: **an** (nötig für die Anmeldung per Turnier-Passwort; Rechte gibt es trotzdem nur über Admin-Tabelle bzw. Turnier-Passwort)
   - *Allow anonymous sign-ins*: **an**
   - *Email*: aktiviert lassen, *Confirm email*: **aus**
2. Sonst nichts – es gibt keinen Mailversand.

### 3. Ersten Admin anlegen (dich)
1. **Authentication › Users › Add user › Create new user**
   - E-Mail: `robin@dart-turnier.example` (Benutzername + `@dart-turnier.example`; die Adresse ist nur ein Platzhalter)
   - Passwort: selbst wählen
   - *Auto Confirm User*: **an**
2. **SQL Editor**:
   ```sql
   insert into public.admins (user_id, username, display_name)
   select id, 'robin', 'Robin' from auth.users where email = 'robin@dart-turnier.example';
   ```
3. Danach meldest du dich in der App mit Benutzername `robin` an und legst alle weiteren Admins unter **Admins** an.

### 4. Edge Function für die Admin-Verwaltung
Entweder im Dashboard unter **Edge Functions › Deploy a new function › Via Editor**:
Name `admin-users`, Inhalt von `supabase/functions/admin-users/index.ts` einfügen, **Deploy**.
Oder per CLI: `supabase functions deploy admin-users`.
*Verify JWT* eingeschaltet lassen.

### 5. App verbinden
In `js/config.js` eintragen (**Project Settings › API**):
- `SUPABASE_URL` = Project URL
- `SUPABASE_ANON_KEY` = `anon`/`publishable` key (öffentlich, darf im Code stehen).
  **Niemals** den `service_role`/Secret-Key eintragen.

Lokal testen: `python3 -m http.server 8000` und `http://localhost:8000` öffnen.

### 6. Veröffentlichen (Vercel)
Vercel › **Add New › Project** › dieses Repository › Framework *Other*, Build command leer, Output directory `.` › **Deploy**.
Jede Änderung im Repository wird automatisch veröffentlicht.

### 7. Aktiv halten (nur kostenloser Plan)
Kostenlose Supabase-Projekte pausieren nach einer Woche ohne Aktivität. Der Workflow `keepalive.yml` fragt die
Datenbank alle drei Tage kurz ab. Dafür im Repository unter **Settings › Secrets and variables › Actions** die Secrets
`SUPABASE_URL` und `SUPABASE_ANON_KEY` anlegen.

---

## Tests

```bash
npm test                 # Turnierlogik, X01-Regeln, Statistik (Node ≥ 20)
python3 test/ui_admin_test.py   # Oberfläche Turnierleitung mit Attrappe (Playwright + Chrome)
python3 test/ui_counter_test.py # Counter inkl. Netzausfall und Neuladen mit Server-Attrappe
python3 test/ui_live_test.py    # Live- und TV-Ansicht mit halb gespieltem Turnier
bash test/db_test.sh     # Datenbank: Zugriffsregeln, Counter, kompletter Turnierablauf (lokales Postgres 16)
```
Beide laufen auch automatisch bei jedem Push (GitHub Actions).

## Hallen-Bildschirm

Turnier › **Hallen-Bildschirm**: Link am Rechner/TV-Stick des Bildschirms einmal öffnen (Doppelklick = Vollbild).
Danach schaltet die Turnierleitung von dort aus um: Turnierbetrieb (Abfolge aus Laufende Spiele, Scheibe für Scheibe, Alle Spiele kompakt, Ranglisten, Letzte Ergebnisse – je an/aus, Reihenfolge und Sekunden; gespeichert in `tournaments.screen.flow`, Logik in `js/ui/screen-flow.js`), Warteschlange, Bühne/Finale (Spiel wählbar), Ranglisten, Ansage.

Optionen in der Adresse (ohne Fernsteuerung): `&mode=queue|stage|stats|auto|auto2`, `&sec=20` (gleiche Wechselzeit für alle Folien, zum Testen); `auto2` ist der frühere „Turnierbetrieb 2“ und entspricht der Abfolge Scheibe für Scheibe → kompakt → Ranglisten.

### Auslosungs-Show
Turnierleitung › Hallen-Bildschirm › **Auslosungs-Show**: zeigt die festgeschriebene erste Runde als Ziehung (Lostopf → Spielautomat → Übersicht, Freilose markiert, Konfetti am Ende). Steuerung: „Nächste Paarung ziehen“ oder Automatik (alle 10 s, zeitbasiert – Bildschirm und Turnierleitung rechnen denselben Stand). Neuladen zeigt bereits gezogene Paarungen sofort.

### Letzter Wurf
- **Bühne:** Jede neue Aufnahme des gezeigten Spiels wird ca. 3 s groß eingeblendet (180 und Checkout 5 s, farbig; Überworfen rot). Danach steht sie im Verlauf des laufenden Legs unter der Spielkarte (neueste gelb umrandet).
- **Turnierbetrieb/Warteschlange:** Jede Spielkarte zeigt „zuletzt …“; eine **180** wird auf jeder Ansicht mit Scheibennummer eingeblendet (nicht bei Ansagen).
- Gezeigt wird die Summe der Aufnahme – einzelne Darts werden nicht gespeichert.

## Hilfe im Tool

Knopf **„? Hilfe“** unten rechts (am Counter oben rechts) auf Startseite, Turnierleitung, Counter und Live-Ansicht. Öffnet direkt das Thema zur aktuellen Seite; 16 Themen von „Was kann das Tool?“ bis „Wenn etwas nicht klappt“, mit Suche und „Weiter“ zum Durchlesen. Texte stehen in `js/ui/help-content.js`.

## Runden erst nach Freigabe (Migration 012)

`rounds.needs_release` hält Spiele einer Runde aus der automatischen Scheibenverteilung (`_assign_boards`), bis `admin_release_match(match, board?)` sie freigibt – optional direkt auf eine Wunsch-Scheibe (ein dort nur aufgerufenes Spiel geht zurück in die Warteschlange, eine laufende Scheibe wird abgelehnt). Einstellen in *Auslosung & Baum › Spielformat je Runde*, Freigeben im *Spielbetrieb › Wartet auf Freigabe*. `admin_set_board(…, null)` und das Zurücksetzen eines Spiels auf „offen“ heben die Freigabe wieder auf.

## Spielzusammenfassung

Klick auf ein beendetes/laufendes Spiel im Turnierbaum oder in den Ergebnissen (Live-Ansicht und Turnierleitung) öffnet `js/ui/match-summary.js`: Average, erste 9, höchste Aufnahme, 180/140+/100+, höchstes Finish, bestes Leg, Checkout-Quote (nur wenn Darts aufs Doppel erfasst werden), Leg-Verlauf. Berechnung über `computeStats` aus den gespeicherten Aufnahmen; Spiele mit Ergebnis von Hand haben keine Wurfdaten.

## Darstellung je Turnier

Turnier › Einstellungen › **Darstellung**: Farbpalette (Klassik, FV Fulgenstadt Schwarz-Rot-Weiß, Nachtblau, Schwarz-Gold, Pub, Hell), optional eigene Vereinsfarbe und eigenes Logo (ersetzt die Dartscheibe oben links). Gilt für Hallen-Bildschirm, Live-Ansicht und Counter; die Turnierleitung übernimmt sie, solange ein Turnier geöffnet ist (Übersicht und Anmeldung bleiben Standard).

- `tournaments.theme` (jsonb: `palette`, `brand`, `logo` = Versionskennung), Logo als verkleinerte Data-URL in `tournament_logos` (max. 400 KB, Lesen wie das Turnier, Schreiben für Verwalter; Counter per `counter_logo(token)`).
- `js/ui/theme.js`: Paletten, `applyTheme`, `setLogo`, `themeKeeper` (lädt das Logo nur bei Änderung). Alle Farben in `css/*.css` laufen über CSS-Variablen; Mischtöne per `color-mix` mit Rückfallfarbe für ältere TV-Browser.

## Rechte & Absicherung (Migration 011)

- **Turnier löschen** und **Turnier-Passwort ändern**: nur Admins oder wer das Turnier angelegt hat (`is_owner`). Helfer mit Turnier-ID + Passwort sehen die Knöpfe nicht; `my_rights(tid)` liefert die Rechte für die Oberfläche.
- `counter_visit` prüft auf dem Server zusätzlich Punktzahl 0–180, Seite a/b, 1–3 Darts.
- Fehlversuche beim Turnier-Passwort: Gerät nach 8, Turnier erst nach 60 in 10 Min. gesperrt (angemeldete Geräte nie betroffen; neues Passwort hebt die Sperre auf).
- **Supabase wachhalten**: `.github/workflows/supabase-wachhalten.yml` fragt zweimal pro Woche die Datenbank ab (Free-Projekte pausieren nach 7 Tagen ohne Nutzung) und hält den Zeitplan selbst aktiv.

## Last bei vielen Zuschauern (Supabase Free)

Supabase Free erlaubt für Echtzeit höchstens 200 gleichzeitige Verbindungen und 100 Nachrichten/s; das Datenvolumen ist auf 5 GB/Monat begrenzt. Deshalb:

| Ansicht | Aktualisierung |
|---|---|
| Hallen-Bildschirm, Turnierleitung, Counter | Echtzeit (Supabase Realtime) + Sicherheitsabruf |
| Live-Ansicht (Besucher-Handys) | **Abruf statt Echtzeit** (`pollMode` in `js/live-data.js`): alle 5 s nur Spiele mit neuem `updated_at` und neue Aufnahmen (15 s Überlappung), Aufnahmen geänderter Spiele komplett; alle 30 s Turnier/Runden/Startplätze/Scheiben; alle 5 min alle Spiele. Pausiert bei verdecktem Tab. |

Migration `010_besucher_abruf.sql`: Trigger setzt `matches.updated_at` bei jeder Änderung; Löschen/Ändern einer Aufnahme markiert das Spiel als geändert; Indizes für die Abfragen. Tests: `test/live-poll.test.mjs`, `test/db_test_abruf.sql`.

## Notbetrieb, Verbindungsanzeige & Export

- **Verbindungsanzeige** (`js/ui/connection.js`): TV, Turnierleitung und Live-Ansicht prüfen alle 15 s den Server; bei Ausfall roter Balken „Keine Verbindung seit … – Stand von hh:mm“, danach automatisches Neuladen.
- **Notfallpaket** (`js/notfall/`): Turnierleitung › *Notfall & Export* › „Notfallpaket herunterladen“ erzeugt **eine HTML-Datei** mit eingebettetem Turnierstand und Notfall-App (Scheiben, Warteschlange, Baum, Ergebnis eintragen, Hallenansicht `#halle` fürs HDMI-Fenster). Läuft per Doppelklick ohne Server; Stand liegt im Browser-Speicher (nur das Hauptfenster schreibt, mit Versionszähler). Baumlogik = Datenbankregeln (`_try_resolve/_place/_forward/_assign_boards`).
- **Rückimport**: „Ergebnisse sichern“ im Paket → JSON → *Ergebnisse aus Notbetrieb übernehmen*. Trägt der Reihe nach per `admin_set_result` ein, überspringt Vorhandenes, listet Abweichungen. Mehrfaches Hochladen ist unschädlich.
- **Excel-Export** (`js/export-xlsx.js`, SheetJS per CDN): Übersicht/Platzierungen, Startplätze mit Statistik, Spiele, Ranglisten, Aufnahmen.
- Test: `test/ui_notfall_test.py` spielt ein komplettes Turnier im Notbetrieb und spielt es zurück (Mock rechnet mit der Original-Engine → jede Abweichung fällt auf). `NF_N`, `NF_SEED`, `NF_CONFLICT=1`, `XLSX_LIB` steuern Varianten.

## Spielerstatistik (Migration 013)

*Spieler › Statistik* (`#/spieler/<id>`, `js/admin/player-stats.js`, nur Admins): Werte über alle Turniere oder je Turnier, aus `admin_player_stats()` und `admin_player_profile(id)`. Nur beendete Spiele an Einzel-Startplätzen; bei Teams ist nicht gespeichert, wer geworfen hat. Checkquote = beendete Legs je Aufnahme ab höchstens 50 Rest, nur Double-Out.

## Solo: Training (Migration 013)

`training.html`, `js/training.js` – ohne Anmeldung, Spielstand und Verlauf nur im `localStorage`. Gegner aus `js/engine/bot.js`: Jeder Dart wird mit normalverteilter Streuung (mm) auf die Scheibe geworfen, getrennt für Punkten und Auschecken (Rest ≤ 50).

- **Computer**: sieben Stufen nach Average.
- **Spieler**: Streuung aus den Turnierwerten (`fitPlayer`), bei wenig Daten zur erwarteten Checkquote hin gestützt. Prüfung mit 20 Startplätzen des Grand Slam 2026: Average im simulierten Duell im Mittel 2 Punkte neben dem echten.
- **Statistik** (`js/training-stats.js`, `training.html#statistik`): Verlauf mit allen Aufnahmen, höchstens 500 Spiele je Gerät; Einträge ohne `v` stammen aus der ersten Version.
- `training_opponents()` ist öffentlich lesbar und liefert nur Spielernamen (nie den bürgerlichen Namen) und Wurfwerte aus öffentlichen Turnieren; ohne Spielernamen kein Eintrag.
- Eichkurve neu erzeugen: `node test/bot_calibrate.mjs`. Tests: `test/bot.test.mjs`, `test/ui_training_test.py`.

## Vollbild

Browser schalten aus Sicherheitsgründen nie von selbst in den Vollbildmodus – es braucht einen Tipp, Klick oder Tastendruck.

| Gerät | So geht's |
|---|---|
| Hallen-TV / Laptop am TV | Seite öffnen, **einmal irgendwo klicken oder OK auf der Fernbedienung** → Vollbild. Knopf und Mauszeiger blenden sich nach 4 s aus. Für Daueranzeige ohne jeden Klick: Browser im Kiosk-Modus starten (Chrome/Edge: `--kiosk <URL>`, Fire TV/Android: App „Fully Kiosk Browser“). |
| Tablet/Handy am Counter (Android) | Erster Tipp schaltet Vollbild ein. Dauerhaft: Menü ⋮ → „Zum Startbildschirm hinzufügen“ – das Symbol öffnet direkt den Counter dieser Scheibe, randlos. |
| iPhone / iPad | Teilen → „Zum Home-Bildschirm“, dann über das Symbol öffnen (iPhone kennt keinen Vollbildmodus für Webseiten; der Knopf erklärt das). |
| Live-Ansicht (Besucher) | Nur per Knopf ⛶ unten rechts, damit Scrollen nicht stört. |

Das Startbildschirm-Symbol öffnet immer die zuletzt auf diesem Gerät genutzte Ansicht (Counter, Halle oder Live).

## Turnierbaum am Handy

Die Live-Ansicht zeigt den Turnierbaum standardmäßig als **Runden-Ansicht** (Bracket- und Runden-Chips, Spielkarten untereinander, Hinweis auf den nächsten Gegner, Spielersuche). Der **Gesamtbaum** bleibt umschaltbar und lässt sich per Regler verkleinern (CSS `zoom`).

## Mein Spieler (Live-Ansicht)

Reiter „Mein Spieler“: Auswahl wird im `localStorage` (`dart-my:<Turnier>`, als `id|Name`) gemerkt. Zeigt nächstes Spiel, mögliche Gegner (rekursiv über die zuführenden Spiele, `slotCandidates`), bei laufendem Spiel die Wege bei Sieg/Niederlage, Gegner-Vergleich im Dialog, eigene Statistik mit Ranglistenplatz und alle Spiele. Die Statistik am Handy listet alle Startplätze (`rankings(S, {all: true})`).

## Hallen-Bildschirm: alle Scheiben auf einen Blick

`js/tv-walls.js` – Ansichten `wall` (Scheibenwand), `table` (Anzeigetafel), `spot` (Spotlight, `screen.spotSec`), `band` (Scheibenwand + Laufband/Ticker). In der Turnierleitung gruppiert: „Alle Scheiben auf einen Blick“, „Im Wechsel“ (Turnierbetrieb, dort auch `wall`/`table` als Folien), „Einzelansichten“. Aufrufe: „Jetzt an die Scheibe“ = `queued` (Scheibe fest), „Gleich dran“ = `ready`. Test-Szenario mit 8 Scheiben: `test/live_ui.html?page=tv&big=1&mode=wall`.
