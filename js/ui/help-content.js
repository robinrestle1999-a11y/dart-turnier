/*
 * Inhalte der Hilfe. Reihenfolge = Lesereihenfolge für Neueinsteiger.
 * id wird für die kontextabhängige Hilfe benutzt (welche Seite gerade offen ist).
 * group: Überschrift im Inhaltsverzeichnis.
 */
export const TOPICS = [
  {id: 'start', group: 'Erste Schritte', title: 'Was kann das Tool?', html: `
<p>Mit dem Dart-Turnier-Tool planst und spielst du ein Dartturnier komplett digital – von der Teilnehmerliste bis zur Siegerehrung.</p>
<h4>Die Teile</h4>
<ul>
  <li><b>Turnierleitung</b> (diese Seite, <code>…/admin</code>): Turnier anlegen, Teilnehmer, Scheiben, Auslosung, Spielbetrieb, Hallen-Bildschirm steuern.</li>
  <li><b>Counter</b> (Tablet/Handy an jeder Scheibe, per QR-Code): Punkte eintragen. Rechnet Rest, Checkout-Wege, Legs und Sets selbst.</li>
  <li><b>Hallen-Bildschirm</b> (großer TV): laufende Spiele, „An die Scheibe“-Aufrufe, Turnierbaum, Ranglisten, Finale.</li>
  <li><b>Live-Ansicht</b> (Handy der Zuschauer, per QR-Code): Spielstände, Turnierbaum, Statistiken – freigeschaltet erst mit „Turnier starten“.</li>
  <li><b>Training</b> (Startseite › Solo): allein gegen den Computer oder einen Vereinsspieler werfen, unabhängig vom Turnier.</li>
</ul>
<h4>So läuft ein Turnier ab</h4>
<ol>
  <li>Turnier anlegen und Regeln festlegen</li>
  <li>Startplätze (Einzelspieler und/oder Teams) eintragen</li>
  <li>Scheiben anlegen, QR-Codes ausdrucken und an die Scheiben legen</li>
  <li>Am Turniertag: Check-in, auslosen, Turnier starten</li>
  <li>Das Tool verteilt die Spiele automatisch auf freie Scheiben. An der Scheibe wird per Counter gezählt, das Ergebnis geht automatisch weiter in den Turnierbaum.</li>
</ol>
<p class="mut">Tipp: Die Hilfe kannst du der Reihe nach mit „Weiter“ durchlesen – dann kennst du alles, was du brauchst.</p>`},

  {id: 'zugang', group: 'Erste Schritte', title: 'Zugänge & Rollen', html: `
<p>Es gibt keine E-Mail-Registrierung. Stattdessen:</p>
<table class="help-tbl">
  <tr><th>Wer</th><th>Wie rein?</th><th>Darf was?</th></tr>
  <tr><td><b>Admin</b></td><td>Benutzername + Passwort (Reiter „Admin“)</td><td>Alles: alle Turniere, Spielerdatenbank, Admin-Zugänge, Vereins-Code</td></tr>
  <tr><td><b>Turnierleiter / Helfer</b></td><td><b>Turnier-ID + Turnier-Passwort</b> (Reiter „Turnier öffnen“)</td><td>Nur dieses eine Turnier verwalten</td></tr>
  <tr><td><b>Neues Turnier</b></td><td><b>Vereins-Code</b> (bekommst du vom Admin)</td><td>Ein eigenes Turnier anlegen – du vergibst dabei selbst das Turnier-Passwort</td></tr>
  <tr><td><b>Schreiber am Counter</b></td><td>QR-Code an der Scheibe scannen</td><td>Nur Punkte für die Spiele dieser Scheibe eintragen</td></tr>
  <tr><td><b>Zuschauer</b></td><td>QR-Code auf dem Hallen-Bildschirm oder Turnier-ID auf der Startseite</td><td>Nur ansehen (wenn das Turnier „für Besucher sichtbar“ ist)</td></tr>
</table>
<p><b>Turnier-ID</b>: 6 Zeichen, z. B. <code>K7P-4XM</code>. Sie steht oben im Turnier neben dem Namen (anklicken = kopieren). Turnierlisten sieht niemand außer Admins – ohne ID findet man ein Turnier also nicht.</p>
<p><b>Helfer dazuholen</b>: Turnier-ID und Turnier-Passwort weitergeben. Wird das Passwort unter „Einstellungen › Zugang für Helfer“ geändert, sind alle anderen Geräte ausgesperrt (deines bleibt angemeldet).</p>`},

  {id: 'neu', group: 'Erste Schritte', title: 'Neues Turnier anlegen', html: `
<ol>
  <li>Auf der Anmeldeseite den Reiter <b>„Neues Turnier“</b> wählen.</li>
  <li><b>Vereins-Code</b> eingeben (vom Admin – er steht bei Admins unter „Admins › Vereins-Code“).</li>
  <li>Name, Datum und Modus wählen. Das Format kannst du später unter „Einstellungen“ noch ändern, solange nicht ausgelost ist.</li>
  <li><b>Turnier-Passwort</b> festlegen (mind. 6 Zeichen) und gut merken – damit öffnen du und deine Helfer das Turnier.</li>
</ol>
<p>Danach bist du direkt im neuen Turnier. <b>Notiere dir die Turnier-ID</b> (oben neben dem Namen) – ohne ID und Passwort kommst du von einem anderen Gerät nicht mehr hinein. Ein Admin kann beides jederzeit nachsehen bzw. das Passwort neu setzen.</p>
<p class="mut">Admins legen Turniere direkt in der Turnierliste über „Neues Turnier“ an.</p>`},

  {id: 'oeffnen', group: 'Erste Schritte', title: 'Turnier öffnen', html: `
<ol>
  <li>Reiter <b>„Turnier öffnen“</b>.</li>
  <li>Turnier-ID eingeben (Groß-/Kleinschreibung und Bindestrich egal).</li>
  <li>Turnier-Passwort eingeben → <b>Öffnen</b>.</li>
</ol>
<p>Das Gerät merkt sich den Zugang. Unter „Meine Turniere“ findest du das Turnier beim nächsten Mal direkt.</p>
<p><b>Falsch-Eingaben</b>: Nach mehreren Fehlversuchen wird das Gerät für einige Minuten gesperrt. Kurz warten, dann nochmal.</p>`},

  {id: 'einstellungen', group: 'Turnier vorbereiten', title: 'Einstellungen', html: `
<ul>
  <li><b>Turniermodus</b>: <b>Doppel-K.O.</b> (wer verliert, rutscht in die Verliererrunde; erst die zweite Niederlage scheidet aus) oder <b>K.O.</b> (eine Niederlage = raus).</li>
  <li><b>Startpunkte</b> 301/501/701 und <b>Check-out</b> (Double-Out ist der Standard).</li>
  <li><b>Auslosung</b>: zufällig oder <b>mit Setzliste</b> (dann bekommt jeder Startplatz eine Setz-Nummer, die Stärksten treffen erst spät aufeinander).</li>
  <li><b>Grand Final mit Reset</b> (nur Doppel-K.O.): Gewinnt der Sieger aus der Verliererrunde das Finale, gibt es ein Entscheidungsspiel – beide haben dann je eine Niederlage.</li>
  <li><b>Spiel um Platz 3</b> (nur K.O.).</li>
  <li><b>„Darts aufs Doppel“ abfragen</b>: nur nötig, wenn ihr eine genaue Checkout-Quote wollt – kostet am Counter etwas Zeit.</li>
  <li><b>Für Besucher sichtbar</b>: erlaubt die Live-Ansicht am Handy für Zuschauer.</li>
</ul>
<p><b>Legs/Sets je Runde</b> stellst du nicht hier ein, sondern nach der Auslosung unter „Auslosung & Baum › Spielformat je Runde“ – das geht sogar noch während des Turniers.</p>
<h4>Darstellung</h4>
<p>Farbpalette (z. B. FV Fulgenstadt in Schwarz-Rot-Weiß, Nachtblau, Hell für helle Räume), optional eine <b>eigene Vereinsfarbe</b> und ein <b>eigenes Logo</b>, das oben links statt der Dartscheibe erscheint. Gilt für Hallen-Bildschirm, Live-Ansicht und Counter dieses Turniers; die Vorschau zeigt, wie es wirkt. Auch die Turnierleitung zeigt beim geöffneten Turnier dessen Farben und Logo; die Turnierübersicht bleibt in den Standardfarben./p>
<h4>Zugang für Helfer</h4>
<p>Hier siehst du die Turnier-ID und setzt/änderst das Turnier-Passwort. <b>Passwort ändern</b> und <b>Turnier löschen</b> dürfen nur Admins oder wer das Turnier angelegt hat – Helfer sehen diese Knöpfe nicht.</p>
<h4>Turnier löschen</h4>
<p>Ganz unten. Zur Sicherheit muss der Turniername eingetippt werden. Gelöscht ist gelöscht – alle Spiele und Statistiken sind weg.</p>
<p class="mut">Sind Felder ausgegraut, ist schon ausgelost bzw. das Turnier läuft – dann sind Modus und Spielregeln gesperrt.</p>`},

  {id: 'startplaetze', group: 'Turnier vorbereiten', title: 'Startplätze, Teams & Check-in', html: `
<p>Ein <b>Startplatz</b> ist ein Eintrag im Turnierbaum: entweder ein <b>Einzelspieler</b> oder ein <b>Team</b> (2 oder mehr Spieler, die abwechselnd werfen). Einzelspieler und Teams spielen im selben Baum gegeneinander. Statistiken gibt es je Startplatz.</p>
<ol>
  <li><b>+ Einzelspieler</b> oder <b>+ Team</b> wählen.</li>
  <li>Spieler aus der Liste suchen oder mit <b>+ Neuer Spieler</b> anlegen (Name, Spielername, Walk-on-Song).</li>
  <li>Bei Teams einen Teamnamen vergeben, sonst werden die Namen kombiniert.</li>
</ol>
<p><b>Name im Turnier:</b> Ein Einzelspieler startet unter seinem <b>Spitznamen</b>, wenn in der Spielerliste einer gepflegt ist – sonst unter seinem Namen. Mit <b>„Bearbeiten“</b> beim Startplatz kannst du den Spitznamen ergänzen (er wird auch beim Spieler gespeichert) und den Namen im Turnier frei ändern; „Spitzname verwenden“ / „Echten Namen verwenden“ setzt ihn per Knopfdruck. Nach dem Auslosen heißt der Knopf <b>„Name ändern“</b> – Spiele und Ergebnisse bleiben dabei unverändert.</p>
<h4>Spielerliste</h4>
<p>Es gibt eine <b>gemeinsame Spielerdatenbank</b> des Vereins (pflegen die Admins) und <b>eigene Spieler</b>, die du nur in deinem Turnier anlegst. Ein Admin kann eigene Spieler später in die gemeinsame Datenbank übernehmen.</p>
<h4>Setzliste</h4>
<p>Nur wenn unter Einstellungen „mit Setzliste“ gewählt ist: Spalte <b>Setzplatz</b> ausfüllen (1 = stärkster). Wer keinen Setzplatz hat, wird zugelost.</p>
<h4>Check-in am Turniertag</h4>
<p>Nur <b>eingecheckte</b> Startplätze werden ausgelost. Schalter in der Spalte „Check-in“ antippen, wenn jemand da ist – oder „Alle einchecken“ und Fehlende wieder ausschalten.</p>
<p class="mut">Walk-on-Songs werden nur als Text angezeigt (z. B. auf der Bühne vor dem Finale), nicht abgespielt.</p>`},

  {id: 'scheiben', group: 'Turnier vorbereiten', title: 'Scheiben & QR-Codes', html: `
<ol>
  <li><b>Scheiben anlegen</b>: Anzahl eingeben (z. B. 8). Optional pro Scheibe einen Namen wie „am Fenster“.</li>
  <li><b>QR-Codes drucken</b>: druckt pro Scheibe ein Blatt mit QR-Code. Das Blatt an die Scheibe legen oder kleben.</li>
  <li>Tablet/Handy an der Scheibe: QR-Code scannen – fertig, der Counter für genau diese Scheibe ist offen. Keine Anmeldung nötig.</li>
</ol>
<h4>Tablets vorbereiten (Tipp)</h4>
<ul>
  <li>Akku voll bzw. Ladekabel, Display-Sperre lang stellen (der Counter hält den Bildschirm wach, solange die Seite offen ist).</li>
  <li>Im Browser-Menü „Zum Startbildschirm hinzufügen“ – dann öffnet das Symbol direkt den Counter dieser Scheibe im Vollbild.</li>
</ul>
<h4>Neuer Code</h4>
<p>Ist ein QR-Code „in falsche Hände“ geraten (z. B. abfotografiert und weitergeschickt): <b>Neuer Code</b> – der alte Link funktioniert dann nicht mehr, du musst das neue Blatt drucken. Ein Scheiben-Code taugt nur zum Zählen der Spiele, die gerade an dieser Scheibe laufen; nach dem Turnier ist er wertlos.</p>
<p><b>Deaktivieren</b>: Scheibe bekommt keine Spiele mehr zugeteilt (z. B. kaputt). Ein dort schon aufgerufenes, aber noch nicht begonnenes Spiel geht automatisch zurück in die Warteschlange; ein laufendes Spiel wird noch zu Ende gespielt. <b>Aktivieren</b>: Die Scheibe bekommt sofort das nächste wartende Spiel.</p>
<h4>Links für Bildschirm und Zuschauer</h4>
<p>Unten findest du den Link für die Live-Ansicht. Den Link für den Hallen-Bildschirm gibt es im Reiter „Hallen-Bildschirm“.</p>`},

  {id: 'baum', group: 'Turniertag', title: 'Auslosung, Spielformat & Start', html: `
<ol>
  <li><b>Auslosen (Vorschau)</b>: zeigt den kompletten Turnierbaum. Gefällt er nicht → <b>Neu auslosen</b>.</li>
  <li><b>Festschreiben</b>: erst jetzt wird der Baum gespeichert.</li>
  <li><b>Spielformat je Runde</b> prüfen: Legs (bzw. Sets) für jede Runde, z. B. Vorrunden „Best of 3“, Finale „Best of 5“. → <b>Übernehmen</b>.</li>
  <li><b>Turnier starten</b>: die ersten Spiele werden automatisch auf die freien Scheiben verteilt und erscheinen auf den Countern und dem Hallen-Bildschirm.</li>
</ol>
<h4>Freilose</h4>
<p>Ist die Teilnehmerzahl keine Zweierpotenz (8, 16, 32 …), bekommen die ersten Startplätze ein Freilos und steigen direkt in Runde 2 ein. Das macht das Tool automatisch.</p>
<h4>Format während des Turniers ändern</h4>
<p>Unter „Spielformat je Runde“ jederzeit möglich. Bereits laufende Spiele behalten ihr Format.</p>
<h4>Neu auslosen nach dem Festschreiben</h4>
<p><b>Baum verwerfen</b> – geht nur, solange das Turnier nicht gestartet ist.</p>`},

  {id: 'spielbetrieb', group: 'Turniertag', title: 'Spielbetrieb', html: `
<p>Hier steuerst du das laufende Turnier. Oben siehst du jede Scheibe mit ihrem Spiel:</p>
<ul>
  <li><b>aufgerufen</b> – Spieler sollen zur Scheibe kommen. Am Counter ist das Spiel schon geladen. Darunter steht, wie lange das her ist; <b>ab 5 Minuten ohne Start wird die Scheibe rot</b> – dann Spieler ausrufen oder das Spiel von der Scheibe nehmen.</li>
  <li><b>läuft</b> – es wird geworfen, mit aktuellem Stand.</li>
  <li><b>frei</b> – Scheibe wartet auf das nächste Spiel.</li>
</ul>
<h4>Automatik</h4>
<p>Ist ein Spiel am Counter beendet, rückt der Sieger (und im Doppel-K.O. der Verlierer) automatisch weiter, und die Scheibe bekommt sofort das nächste wartende Spiel. Normalerweise musst du hier <b>nichts tun</b>.</p>
<h4>Wann eingreifen?</h4>
<ul>
  <li><b>Freie Scheiben belegen</b>: falls Scheiben frei sind und trotzdem Spiele warten (z. B. nach dem Aktivieren einer Scheibe).</li>
  <li><b>Von Scheibe nehmen</b>: Spieler sind nicht da → Spiel zurück in die Warteschlange, die Scheibe bekommt das nächste.</li>
  <li><b>Ergebnis eintragen</b>: wenn an einer Scheibe nicht per Counter gezählt wurde (z. B. Tablet leer) – einfach das Endergebnis in Legs/Sets eintragen.</li>
  <li><b>Warteschlange</b>: Spiele, die bereitstehen, aber noch keine Scheibe haben. Über „Ergebnis“ auch hier direkt eintragbar.</li>
</ul>
<h4>Runden erst nach Freigabe (z. B. Walk-on im Halbfinale/Finale)</h4>
<p><b>Auslosung geheim bis zum Start:</b> Nach dem „Festschreiben“ sehen Zuschauer-Handys und Hallen-Bildschirm noch <b>keine Paarungen</b> – nur „Gleich geht's los“ und die angemeldeten Startplätze. Die <b>Auslosungs-Show</b> deckt die Paarungen auf der Leinwand auf; erst <b>„Turnier starten“</b> schaltet Turnierbaum, „Mein Spieler“ und die Live-Spiele frei. Reihenfolge also: festschreiben → Show → starten. Hat die Show noch nicht alle Paarungen gezeigt, warnt „Turnier starten“ vorher.</p>
<p><b>Turnierbaum überblicken:</b> Unter „Auslosung & Baum“ über dem Baum den Regler <b>„Größe“</b> verschieben oder <b>„Ganzer Baum“</b> drücken – dann passt der Baum in die Fensterbreite (Linien inklusive). „100 %“ stellt zurück; die Größe merkt sich das Gerät. Die Turnierleitung nutzt die volle Fensterbreite, auch wenn du im Browser herauszoomst.</p>
<p>Unter <b>Auslosung & Baum › Spielformat je Runde</b> bei der Runde <b>„Erst nach Freigabe“ 🔒</b> anhaken. Spiele dieser Runde werden dann <b>nicht automatisch</b> aufgerufen, auch wenn beide Gegner feststehen – sie erscheinen im Spielbetrieb unter <b>„Wartet auf Freigabe“</b>.</p>
<ul>
  <li>Für den Walk-on den Hallen-Bildschirm unter <b>Hallen-Bildschirm › Bühne / Finale</b> auf das Spiel umschalten – dort erscheinen beide Namen groß mit ihren Walk-on-Songs.</li>
  <li><b>Freigeben …</b>: wählen, ob das Spiel an die <b>nächste freie Scheibe</b> geht oder direkt an eure <b>Hauptscheibe</b> (z. B. Scheibe 4). Ist dort nur ein Spiel aufgerufen, geht dieses zurück in die Warteschlange; läuft dort gerade ein Spiel, ist die Scheibe gesperrt.</li>
  <li>Alle anderen Runden laufen währenddessen normal weiter. „Von Scheibe nehmen“ macht die Freigabe wieder rückgängig.</li>
</ul>
<h4>Pause (z. B. Arzttermin)</h4>
<p>Muss jemand zwischendurch weg: unter <b>Pausen › Startplatz pausieren</b> wählen, bis wann (oder „bis ich ihn zurückmelde“). Seine Spiele werden so lange <b>nicht aufgerufen</b>, die Scheiben bekommen die nächsten Spiele – nichts blockiert. Ein schon aufgerufenes, noch nicht begonnenes Spiel wird automatisch von der Scheibe genommen. Ist er zurück (Zeit abgelaufen oder „Ist zurück“), kommt sein Spiel als Nächstes dran.</p>
<p class="mut">Hinweis: Im Doppel-K.O. hängen spätere Runden an seinen Ergebnissen – eine lange Pause kann daher irgendwann doch zum Warten führen.</p>
<h4>Falsches Ergebnis korrigieren</h4>
<p>Unter <b>Zuletzt beendet</b> (bzw. „Alle anzeigen“) beim Spiel auf <b>Korrigieren</b>:</p>
<ul>
  <li><b>Korrigieren</b>: richtiges Ergebnis eintragen – der Baum wird angepasst.</li>
  <li><b>Nur wieder öffnen</b>: Spiel wird wieder spielbar (z. B. am Counter weiterspielen).</li>
</ul>
<p>Das geht nur, solange das <b>Folgespiel noch nicht begonnen</b> hat. Sonst zuerst das Folgespiel korrigieren/öffnen.</p>`},

  {id: 'counter', group: 'Turniertag', title: 'Counter an der Scheibe', html: `
<p>Für die Schreiber an der Scheibe. Der Counter zeigt immer das Spiel, das dieser Scheibe gerade zugeteilt ist.</p>
<h4>Spiel beginnen</h4>
<ol>
  <li>Eingabeart wählen: <b>Punkte je Aufnahme</b> (Summe der 3 Darts tippen, am schnellsten) oder <b>Jeder Dart einzeln</b> (Single/Double/Triple + Feld antippen – rechnet die Summe selbst, gut für Ungeübte).</li>
  <li>Antippen, <b>wer anwirft</b> (z. B. nach Ausbullen).</li>
</ol>
<h4>Während des Spiels</h4>
<ul>
  <li>Grün hinterlegt = wer gerade wirft. Rest und <b>Checkout-Vorschlag</b> stehen groß dabei.</li>
  <li>Nach jeder Aufnahme die Punkte eingeben und bestätigen. Überworfen erkennt der Counter selbst.</li>
  <li>Bei einem Checkout fragt der Counter, mit dem wievielten Dart gefinisht wurde.</li>
  <li><b>Vertippt?</b> „Rückgängig“ nimmt die letzte Aufnahme zurück.</li>
  <li>Legs, Sets und wer das nächste Leg anwirft, verwaltet der Counter selbst.</li>
</ul>
<h4>Spielende</h4>
<p>Am Spielende zeigt der Counter die <b>Spielstatistik</b> beider Spieler (Average, höchste Aufnahme, 180er, höchstes Finish). Beide Spieler kurz aufs Ergebnis schauen lassen → <b>Ergebnis bestätigen</b>. Danach erscheint automatisch das nächste Spiel dieser Scheibe; die Statistik des letzten Spiels bleibt darunter zum Aufklappen.</p>
<h4>WLAN weg?</h4>
<p>Einfach weiterzählen. Alles wird auf dem Gerät gespeichert und automatisch nachgesendet, sobald wieder Verbindung da ist (Anzeige oben: „● gespeichert“ = alles angekommen, „Keine Verbindung · 3 wartet“ = wird nachgesendet). Seite nicht schließen und Browserdaten nicht löschen.</p>
<p class="mut">Warnung „auf einem anderen Gerät geöffnet“: Die Scheibe ist doppelt offen – bitte nur auf einem Gerät zählen.</p>`},

  {id: 'halle', group: 'Turniertag', title: 'Hallen-Bildschirm', html: `
<p>Für den großen TV in der Halle. Im Reiter <b>Hallen-Bildschirm</b> findest du den Link (öffnen oder kopieren) und steuerst, was der TV zeigt – der TV selbst muss dafür nicht bedient werden.</p>
<h4>Ansichten</h4>
<ul>
  <li><b>Auslosungs-Show</b>: die erste Runde wird Paarung für Paarung „aus dem Lostopf gezogen“ – Namen rattern wie am Spielautomaten durch, bleiben stehen und wandern in die Übersicht. Per Knopf „Nächste Paarung ziehen“ (gut zum Moderieren) oder „Automatisch ablaufen lassen“ (eine Paarung alle 10 s). Gezeigt wird die festgeschriebene Auslosung – also vorher auslosen und festschreiben, danach das Turnier starten.</li>
  <li><b>Alle Scheiben auf einen Blick</b> – für den Spielbetrieb mit vielen Scheiben (z. B. 8): jedes laufende Spiel ist ständig zu sehen, nichts blättert weiter.
    <ul>
      <li><b>Scheibenwand</b>: je Scheibe eine Kachel – beide Spieler nebeneinander mit großem Rest, Legs, „● AM WURF“ und Checkout-Weg</li>
      <li><b>Anzeigetafel</b>: je Scheibe eine Zeile wie im Stadion, rechts Aufrufe, die Ranglisten im Wechsel (alle unter „Ranglisten auf dem Bildschirm“ gewählten, Sekunden einstellbar) und der QR-Code – am besten lesbar auf Entfernung</li>
      <li><b>Scheibenwand + Laufband</b>: sehr große Reststände, unten die Aufrufe und ein Ticker mit 180ern, High Finishes, Ergebnissen und Top-Average</li>
      <li><b>Spotlight + Laufband</b>: ein Spiel groß – unter dem Spielstand mittig Average, 180er, 140+ und 100+ im Vergleich, darunter die letzten Aufnahmen des Legs –, daneben alle Scheiben kompakt, unten wie beim Laufband die Aufrufe und der Ticker. Wer Matchdarts oder einen möglichen Checkout hat, kommt zuerst; sonst wechselt es reihum (Sekunden je Spiel einstellbar)</li>
    </ul>
    Überall gilt: <b>„Jetzt an die Scheibe“</b> = aufgerufen, die Scheibe steht fest (die Kachel/Zeile der Scheibe zeigt „Aufgerufen – bitte an Scheibe …“); <b>„Gleich dran“</b> = spielbereit, wartet auf eine freie Scheibe. Grüner Rahmen = Checkout möglich bzw. Matchdarts, roter Rahmen mit „180!“ = gerade eine 180 geworfen. Freie Scheiben stehen blass mit „frei“.</li>
  <li><b>Turnierbetrieb</b> (Standard): links laufen die Ansichten im Wechsel, die du unter <b>„Turnierbetrieb: Ansichten und Anzeigedauer“</b> auswählst – je mit Häkchen, Reihenfolge (Pfeile) und Sekunden:
    <ul>
      <li><b>Laufende Spiele</b>: bis zu 4 Spiele gleichzeitig mit Restpunkten (Sekunden je Seite)</li>
      <li><b>Scheibe für Scheibe</b>: ein Spiel groß mit Restpunkten, Leg-Verlauf und Vergleich; bei aufgerufenen Spielen „Bitte an Scheibe …“ (Sekunden je Scheibe)</li>
      <li><b>Alle Spiele kompakt</b>: alle laufenden Spiele in einer Liste, nur Legs/Sets</li>
      <li><b>Ranglisten</b>: die unter „Ranglisten auf dem Bildschirm“ gewählten Listen</li>
      <li><b>Letzte Ergebnisse</b>: die zuletzt beendeten Spiele</li>
      <li><b>Scheibenwand</b> / <b>Anzeigetafel</b>: wie oben, als Folie über die ganze Breite (mit eigenen Aufrufen)</li>
    </ul>
    Standard: Laufende Spiele 20 s, Ranglisten 15 s. Ansichten ohne Inhalt werden übersprungen; läuft gerade kein Spiel, steht dort „Gerade läuft kein Spiel“ mit den letzten Ergebnissen. Änderungen wirken sofort am TV. Rechts durchgehend „An die Scheibe“, nach Turnierende das Siegertreppchen.</li>
  <li>Den <b>Turnierbaum</b> sehen Zuschauer in der Live-Ansicht am Handy (QR-Code am Bildschirm bzw. Turnier-ID).</li>
  <li><b>Warteschlange</b>: groß, wer als Nächstes dran ist.</li>
  <li><b>Bühne</b>: ein Spiel ganz groß mit Statistik-Vergleich – ideal fürs Finale. Vor dem Spiel mit Walk-on-Songs.</li>
  <li><b>Ranglisten</b>: standardmäßig Average, 180er und Höchste Finishes (die besten Checkouts – ein Spieler kann mehrfach vorkommen). Welche Listen erscheinen, wählst du darunter unter <b>„Ranglisten auf dem Bildschirm“</b> (gilt auch für die Ansicht „Ranglisten“ im Turnierbetrieb).</li>
  <li><b>Ansage</b>: eigener Text, z. B. „Pause bis 20:30“ oder „Siegerehrung in 5 Minuten“.</li>
</ul>
<h4>Einblendungen</h4>
<p>Auf der Bühne wird jede Aufnahme groß eingeblendet und erscheint danach im Leg-Verlauf. In den anderen Ansichten wird jede <b>180</b> mit Scheibennummer eingeblendet.</p>
<h4>Vollbild am TV</h4>
<p>Link am TV-Browser öffnen und <b>einmal klicken bzw. OK auf der Fernbedienung</b> – dann Vollbild. Ganz ohne Klick: Browser im Kiosk-Modus starten (z. B. App „Fully Kiosk Browser“ auf dem Fire-TV-Stick).</p>
<p>Der QR-Code unten rechts auf dem TV führt Zuschauer zur Live-Ansicht.</p>`},

  {id: 'live', group: 'Turniertag', title: 'Live-Ansicht für Zuschauer', html: `
<p>Zuschauer scannen den QR-Code auf dem Hallen-Bildschirm oder geben auf der Startseite die Turnier-ID ein.</p>
<ul>
  <li><b>Live</b>: laufende Spiele mit Stand, aufgerufene Spiele</li>
  <li><b>Mein Spieler</b>: einmal den eigenen Spieler bzw. das Team wählen (bleibt auf dem Handy gespeichert). Dann: nächstes Spiel mit Scheibe und Gegner – steht der Gegner noch nicht fest, die möglichen Gegner; läuft das Spiel, wohin es bei Sieg bzw. Niederlage weitergeht und gegen wen. Gegner antippen zeigt seine Statistik im direkten Vergleich und bisherige Duelle. Darunter die eigene Statistik mit Platz in der Rangliste und alle eigenen Spiele.</li>
  <li><b>Turnierbaum</b>: standardmäßig <b>Runden</b> – oben Winner-/Loser-Bracket/Finale und die Runde wählen (die laufende Runde ist vorausgewählt), darunter die Spiele groß untereinander mit Stand und Scheibe. Unter jedem offenen Spiel steht, gegen wen Sieger bzw. Verlierer als Nächstes spielt. Das Suchfeld zeigt alle Spiele eines Spielers. <b>Gesamtbaum</b> zeigt den kompletten Baum, mit dem Regler „Größe“ verkleinerbar.</li>
  <li><b>Statistik</b>: Ranglisten mit allen Startplätzen (wer beim Average noch zu wenige Aufnahmen hat, steht darunter „noch nicht gewertet“)</li>
  <li><b>Ergebnisse</b>: alle beendeten Spiele</li>
</ul>
<p>Voraussetzung: In den Turnier-Einstellungen ist <b>„Für Besucher sichtbar“</b> eingeschaltet. Zuschauer können nichts ändern.</p>
<p><b>Spielzusammenfassung:</b> Im Turnierbaum oder unter „Ergebnisse“ ein beendetes oder laufendes Spiel antippen – dann erscheinen Average, erste 9 Darts, höchste Aufnahme, 180er/140+/100+ (kumulativ gezählt: eine 180 zählt auch bei 140+ und 100+), höchstes Finish, bestes Leg, Checkout-Quote (wenn Darts aufs Doppel abgefragt werden) und alle Legs. Das geht genauso in der Turnierleitung (Turnierbaum und „Zuletzt beendet“).</p>
<p>Die Zuschauer-Handys holen sich alle paar Sekunden nur die Änderungen ab (keine dauerhafte Echtzeit-Verbindung). So bleiben auch bei sehr vielen Zuschauern TV, Counter und Turnierleitung schnell. Liegt das Handy in der Tasche, pausiert der Abruf.</p>`},

  {id: 'spieler', group: 'Für Admins', title: 'Spielerdatenbank', html: `
<p>Nur für Admins. Hier pflegst du die gemeinsamen Spieler des Vereins, die in allen Turnieren auswählbar sind.</p>
<ul>
  <li><b>Gemeinsame</b>: in allen Turnieren auswählbar.</li>
  <li><b>Nur in einem Turnier</b>: Spieler, die ein Turnierleiter nur für sein Turnier angelegt hat. Mit <b>Übernehmen</b> in die gemeinsame Datenbank holen.</li>
  <li><b>Archiviert</b>: nicht mehr aktive Spieler (bleiben in alten Turnieren erhalten).</li>
  <li><b>Testspieler</b>: zum Ausprobieren, überall mit <span class="badge test">Test</span> markiert und in der Spielerauswahl am Ende. „Alle Testspieler löschen“ räumt nach dem Testen auf.</li>
</ul>
<h4>Spieler löschen</h4>
<p><b>Löschen</b> geht nur, wenn der Spieler in <b>keinem Turnier</b> eingetragen ist – sonst würden Startplätze und Statistiken kaputtgehen. Das Tool sagt dir, in welchem Turnier er noch steht. Dann entweder dort entfernen (vor der Auslosung), das (Test-)Turnier löschen oder den Spieler stattdessen <b>archivieren</b>.</p>
<p>Geburtsjahr und Notizen sehen nur Admins.</p>
<h4>Statistik je Spieler</h4>
<p><b>Statistik</b> öffnet alle Werte eines Spielers über alle Turniere oder für ein einzelnes Turnier: Average, Checkquote, Siege, Bestwerte und jedes Spiel.</p>
<ul>
  <li>Gewertet werden beendete Spiele an Einzel-Startplätzen. Bei Teams ist nicht gespeichert, wer geworfen hat.</li>
  <li><b>Checkquote</b>: wie viele Aufnahmen bei höchstens 50 Rest das Leg beendet haben (nur Double-Out).</li>
</ul>`},

  {id: 'training', group: 'Solo', title: 'Training gegen virtuelle Gegner', html: `
<p>Du wirfst an deiner Scheibe und trägst deine Punkte ein, der Gegner wirft von selbst.</p>
<ul>
  <li><b>Computer</b>: sieben Stärken vom Anfänger bis zum Profi. Der Average gilt für ein Duell mit einem gleich starken Gegner.</li>
  <li><b>Spieler aus der Datenbank</b>: wirft so stark, wie der Spieler im Turnier gepunktet und gecheckt hat. Bei wenigen Aufnahmen auf Doppel wird die Checkquote zum Teil geschätzt.</li>
</ul>
<p>In der Liste stehen Spieler der gemeinsamen Datenbank mit eigenem <b>Spielernamen</b> und mindestens 10 Aufnahmen über 170 Rest. Wer keinen Spielernamen hat, erscheint nicht.</p>
<p><b>Rückgängig</b> nimmt deine letzte Aufnahme zurück, der Gegner wirft danach neu. Ein unterbrochenes Spiel geht nach dem Neuladen weiter. Verlauf und Spielstand liegen nur auf diesem Gerät und zählen nicht zur Turnierstatistik.</p>`},

  {id: 'trainingsstatistik', group: 'Solo', title: 'Trainingsstatistik', html: `
<p>Training › <b>Ganze Statistik</b> zeigt deine Werte über alle Trainingsspiele auf diesem Gerät, auf Wunsch nur gegen einen Gegner oder in einer Spielart.</p>
<ul>
  <li><b>Checkquote</b>: Aufnahmen bei höchstens 50 Rest, die das Leg beendet haben (nur Double-Out).</li>
  <li><b>Beim Punkten</b>: Average, solange mehr als 170 Rest stehen.</li>
  <li><b>Training und Turnier</b>: Wähle deinen Spielernamen, um beides zu vergleichen.</li>
  <li>Ein Spiel antippen zeigt beide Seiten und jedes Leg.</li>
</ul>
<p>Spiele aus der ersten Version des Trainings haben nur Ergebnis, Average und höchstes Finish gespeichert.</p>`},

  {id: 'admins', group: 'Für Admins', title: 'Admins & Vereins-Code', html: `
<h4>Admin-Zugänge</h4>
<p>Neuen Admin anlegen: Benutzername + Startpasswort vergeben und der Person persönlich mitteilen. Passwörter kannst du zurücksetzen, Zugänge deaktivieren. Dich selbst und den letzten aktiven Admin kann man nicht sperren.</p>
<h4>Vereins-Code</h4>
<p>Mit dem Vereins-Code darf jemand ein <b>eigenes Turnier anlegen</b> – mehr nicht. Er sieht damit keine anderen Turniere. Ändern, falls er an die Falschen geraten ist; bereits angelegte Turniere bleiben unberührt.</p>`},

  {id: 'checkliste', group: 'Praxis', title: 'Checkliste Turniertag', html: `
<h4>Vorher (Tage davor)</h4>
<ul class="help-check">
  <li>Turnier anlegen, Regeln einstellen</li>
  <li>Startplätze eintragen (Teams, Setzliste falls gewünscht)</li>
  <li>Scheiben anlegen, QR-Codes drucken</li>
  <li>Probelauf: ein Spiel am Handy zählen, Hallen-Bildschirm testen</li>
  <li>Am Vortag: Turnierleitung einmal öffnen (die Datenbank „schläft“ sonst evtl. ein)</li>
</ul>
<h4>Aufbau in der Halle</h4>
<ul class="help-check">
  <li>WLAN prüfen (an der hintersten Scheibe!)</li>
  <li>Handy-Hotspot als Reserve: alle Tablets und den TV einmal damit verbinden</li>
  <li>HDMI-Kabel vom Laptop der Turnierleitung zum TV bereitlegen</li>
  <li>QR-Blätter an die Scheiben, Tablets scannen den Code und laden</li>
  <li>TV: Hallen-Bildschirm-Link öffnen, einmal klicken (Vollbild)</li>
  <li>Turnierleitung auf Laptop/Handy geöffnet</li>
</ul>
<h4>Start</h4>
<ul class="help-check">
  <li>Check-in aller Anwesenden</li>
  <li>Auslosen → Festschreiben → Format je Runde prüfen</li>
  <li>Hallen-Bildschirm auf <b>Auslosungs-Show</b> – Paarungen ziehen</li>
  <li>Bildschirm auf „Turnierbetrieb“ → Turnier starten</li>
  <li><b>Notfallpaket herunterladen</b> (Reiter „Notfall & Export“) – und nach jeder Runde erneuern</li>
  <li>Ansage: „Bitte auf den TV achten, wer an welche Scheibe muss“</li>
</ul>
<h4>Finale</h4>
<ul class="help-check">
  <li>Hallen-Bildschirm auf <b>Bühne</b> mit dem Finalspiel stellen</li>
  <li>Danach „Automatisch“ → Siegertreppchen, oder Ansage für die Siegerehrung</li>
  <li>Zum Schluss: Excel-Export fürs Archiv</li>
</ul>`},

  {id: 'notfall', group: 'Praxis', title: 'Notbetrieb ohne Internet & Export', html: `
<p>Fällt WLAN oder Internet aus, zeigen TV, Turnierleitung und Handys oben bzw. unten einen roten Balken <b>„Keine Verbindung“</b> mit der Uhrzeit des letzten Stands.</p>
<h4>Kurzer Ausfall (wenige Minuten)</h4>
<ul>
  <li>Einfach weiterspielen: Die Counter zählen offline weiter und senden alles nach, sobald das Netz zurück ist.</li>
  <li>Laufende Spiele zu Ende spielen und „Ergebnis bestätigen“. Das <b>nächste</b> Spiel kommt aber erst auf die Scheibe, wenn wieder Verbindung da ist.</li>
  <li>Handy-Hotspot einschalten – vorbereitete Geräte wechseln von selbst.</li>
</ul>
<h4>Längerer Ausfall: Notbetrieb</h4>
<ol>
  <li>Auf dem Laptop das zuletzt heruntergeladene <b>Notfallpaket</b> (Datei „Notfallpaket … .html“ in den Downloads) per Doppelklick öffnen. Kein Internet nötig.</li>
  <li>Der Turnierstand ist drin: Scheiben, Warteschlange, Turnierbaum.</li>
  <li>Spieler zählen mit eigenen Geräten, einer Scorer-App oder auf Papier und melden das Ergebnis an die Turnierleitung → <b>„Ergebnis eintragen“</b>. Sieger und Verlierer rücken automatisch weiter, die Scheibe bekommt das nächste Spiel.</li>
  <li><b>Hallenansicht öffnen</b> → das neue Fenster per HDMI auf den TV ziehen, Doppelklick = Vollbild.</li>
  <li>Zwischendurch <b>„Ergebnisse sichern“</b> (speichert eine kleine Datei).</li>
</ol>
<p class="mut">Nur in <b>einem</b> Fenster eintragen. Die Eingaben bleiben auch nach einem Neustart des Laptops erhalten.</p>
<h4>Netz wieder da</h4>
<ol>
  <li>Im Notfallpaket „Ergebnisse sichern“.</li>
  <li>Turnierleitung → Reiter <b>„Notfall & Export“</b> → „Ergebnisse aus Notbetrieb übernehmen“ → Datei wählen.</li>
  <li>Alles wird der Reihe nach eingetragen. Passt etwas nicht (z. B. weil ein Counter dasselbe Spiel anders beendet hat), steht es unter „Bitte prüfen“ – dort steht auch, wie man es löst. Mehrfaches Hochladen schadet nicht.</li>
</ol>
<p class="mut">Für Spiele im Notbetrieb gibt es nur das Ergebnis, keine Statistik (Average, 180er).</p>
<h4>Excel-Export</h4>
<p>Im selben Reiter: Excel-Datei mit Übersicht und Platzierungen, Startplätzen samt Statistik, allen Spielen, Ranglisten und allen Aufnahmen – fürs Archiv oder eine „Hall of Fame“. Dafür ist Internet nötig.</p>`},

  {id: 'probleme', group: 'Praxis', title: 'Wenn etwas nicht klappt', html: `
<dl class="help-faq">
  <dt>WLAN / Internet weg</dt>
  <dd>Kurz: weiterspielen, Counter senden nach. Länger: Notfallpaket öffnen – siehe <a href="#" data-topic="notfall">Notbetrieb ohne Internet</a>.</dd>
  <dt>Am Counter steht „Warte auf das nächste Spiel“, obwohl Spieler warten</dt>
  <dd>Spielbetrieb öffnen → „Freie Scheiben belegen“. Ist die Scheibe deaktiviert? (Scheiben & QR)</dd>
  <dt>Tablet ist leer / abgestürzt</dt>
  <dd>Anderes Gerät nehmen und den QR-Code scannen – der Spielstand kommt vom Server. Was offline gezählt und noch nicht gesendet war, liegt nur auf dem alten Gerät: dieses später wieder einschalten, dann wird es nachgesendet. Notfalls Ergebnis im Spielbetrieb eintragen.</dd>
  <dt>Falsche Punkte eingegeben</dt>
  <dd>Am Counter „Rückgängig“ für die letzte Aufnahme. Ist das Spiel schon beendet: Spielbetrieb → Zuletzt beendet → Korrigieren.</dd>
  <dt>Spieler sind nicht da / müssen kurz weg</dt>
  <dd>Spielbetrieb → Pausen → „Startplatz pausieren“ (mit Uhrzeit). Tritt jemand gar nicht an: Ergebnis zugunsten des Gegners eintragen („Kampflos“).</dd>
  <dt>Turnier-Passwort vergessen</dt>
  <dd>Ein Admin kann es unter Einstellungen › Zugang für Helfer neu setzen.</dd>
  <dt>Seite sieht komisch aus / alter Stand</dt>
  <dd>Seite neu laden. Hilft das nicht: Tab schließen und Link neu öffnen.</dd>
  <dt>Hallen-Bildschirm zeigt die falsche Ansicht</dt>
  <dd>Reiter „Hallen-Bildschirm“ in der Turnierleitung – der TV folgt innerhalb von Sekunden.</dd>
</dl>`},
];
