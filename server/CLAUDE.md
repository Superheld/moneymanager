# Server — die Shell ohne Fenster

Gilt für alles unter `server/`. Was überall gilt, steht in der `CLAUDE.md` des Projekts;
die Naht zur Datenbank in `src/adapters/persistence/CLAUDE.md`.

## Was der Server ist

Dieselbe App, ohne Fenster: eine zweite **Shell** neben `src-tauri/`. Sie setzt beim Start
ihre Umsetzung der Datenbank-Naht (SQLCipher über Node), fährt die Migrationen und lauscht.
Von `src/` benutzt sie die Persistenz, die Fassaden, die Version und den Spielstand — **der
Kern ist derselbe**, nur der Prozess drumherum ist ein anderer. Warum es ihn gibt (der Abruf
braucht jemanden, der immer da ist; mehrere Fenster, EIN Bestand) und warum das keinen
Umbau des Kerns verlangt, steht in der `CLAUDE.md` der Wurzel unter „Logisch getrennt".

Er ist ein **Zusatz**: die Desktop-App läuft allein wie zuvor, auch ohne ihn.

Zum Betrieb gehört ein Image (`Dockerfile.server` im Wurzelverzeichnis, Ziel: ein
Raspberry Pi, `linux/arm64`), erreichbar nur über Tailscale. Das Netz ist Stufe 4 und hier
nicht beschrieben; der Server selbst nimmt keine Rücksicht darauf, WER ihn erreicht, und
bindet ohne Anweisung nur an `127.0.0.1`.

## Was der Server kann — und was ausdrücklich noch nicht

**Kann (Stufe 1):**

- eine verschlüsselte Datei öffnen (SQLCipher 4, Rohschlüssel — dasselbe Format wie die App),
- die Migrationen fahren, mit Fremdschlüsselprüfung danach (`migrate` aus der Persistenz,
  wortgleich zur App),
- auf Verlangen den erfundenen Spielstand in eine NEUE Datei einspielen (`MM_SPIELSTAND=1`),
- `GET /health` beantworten: App-Version, Stand des Schemas in der Datenbank und Stand,
  den dieser Code erwartet, dazu die Version der Leitung; 200, wenn beide gleich sind,
  sonst 503.

**Kann (Stufe 2a):** die Leitung und die Anmeldung, siehe nächster Abschnitt.

**Kann (Stufe 2b-1):** die Desktop-App arbeitet auf Wunsch mit ihm (Abschnitt „Der Client
der Desktop-App“); dafür antwortet er auf CORS-Vorabfragen der App.

**Kann (Stufe 2b-2):** die Oberfläche selbst ausliefern, damit ein Handy sie im Browser öffnet
und mit dem Bestand auf dem Server arbeitet (Abschnitt „Das Fenster“).

**Kann (Agenten):** einem KI-Agenten lesenden Zugriff geben, über einen eigenen Eingang mit
eigenem Token und Rechten (Abschnitt „Der Eingang für Agenten“).

**Kann (Stufe 3f):** seinen Bestand selbst sichern, wie die App — Abschnitt „Sicherungen“.

**Kann (Stufe 3c):** bei der Bank abrufen und einen Bankzugang prüfen, mit TAN-Rückweg zum Gerät —
Abschnitt „Der Abruf auf dem Server“. Auf dem Pi geht er nur über den Vermittler hinaus — „Der Weg nach draussen (3e)“.

**Kann ausdrücklich noch nicht** — und jedes davon ist eine eigene Entscheidung, kein
vergessener Rest:

| fehlt | Stufe | warum es nicht „nebenbei" dazukommt |
|---|---|---|
| **Der Vermittler auf dem Pi** | 3e | die nftables-Sperre (`haertung/sperre.nft`) lässt den Server heute nichts nach draussen; der Abruf funktioniert dort erst, wenn ein Vermittler nur die Bankadressen der DK-Liste durchlässt |
| **Passphrase-Hülle** | offen | siehe unten |
| **Neuverschlüsseln, Schlüsselwechsel, Zeitsperre** | offen | die App kann es, der Server nicht; er hat keinen Nutzer, der entsperrt |

**Die Passphrase-Hülle ist offen.** Die App wickelt den Datenschlüssel in eine Hülle aus
Passphrase (Argon2id + AEAD, `src-tauri/src/schluessel.rs`) und legt sie neben die Datenbank.
Der Server nimmt stattdessen den **Wiederherstellungscode** selbst — der IST der
Datenschlüssel, in Base32 (Einstellungen → Verschlüsselung in der App) — aus einer Datei.
Das ist für einen Server ohne Menschen daneben die einfachere und ehrlichere Form: eine
Passphrase, die beim Start jemand eintippen müsste, würde ihm sein Neustartverhalten
nehmen, und eine, die er in einer Datei findet, ist nichts anderes als der Schlüssel in
einer Datei. Ob er die Hülle trotzdem nachbaut (um dieselbe Datei neben der App zu teilen,
um den Schlüssel zu wechseln), ist offen und zu entscheiden, wenn die Datei des Servers
und die der App zusammenkommen sollen.

## Entwicklung und Betrieb sind zwei Server

Entwickelt wird gegen einen Server in Docker auf dem Entwicklungsrechner, immer mit dem
Spielstand (`npm run server:lokal`, `scripts/server-lokal.mjs`, `compose.entwicklung.yaml`,
Anleitung im `README.md`: „Lokal entwickeln“); der Pi im Betrieb trägt später echte Daten und
wird nur von der ausgelieferten App und vom Handy benutzt. Was das Skript entscheidet, jeweils
mit Grund:

- **Der Spielstand nur beim Anlegen.** Der Server bricht bei `MM_SPIELSTAND=1` und bestehender
  Datei ab, und das bleibt so; das Skript setzt die Variable nur, solange das Volume keine
  Datenbank hat (die Compose-Datei reicht `0` durch, und `0` heisst „aus").
- **Eigene Namen.** Projekt `moneymanager-entwicklung`, Volume `moneymanager_entwicklung`
  (`external`, vom Skript angelegt und gelöscht): nie der Name des Betriebs.
- **Der Schlüssel liegt in `server/.lokal/`** (Rechte 600, gitignoriert und aus dem
  Docker-Kontext). Der Container liest ihn mit `user: 1000` ohne Rechte-Trick, weil Docker
  Desktop Bind-Mounts mit dem Besitzer des Containerprozesses zeigt.
- **Die Entwicklungs-App erreicht den Pi nicht:** `adresseTesten` mit `entwicklung: true` und
  die `devCsp` kennen nur lokale Adressen (Wurzel-`CLAUDE.md`, „Zwei Datenbestände“).

## Sicherungen (Stufe 3f)

Der Server sichert seinen Bestand selbst, nach denselben Regeln wie die App
(`src-tauri/CLAUDE.md`, „Die App sichert sich selbst, gestaffelt“): Name
`<Dateiname ohne .db>-<JJJJ-MM-TT>.db` in `sicherungen/` neben der Datenbank (im Image
`/daten/sicherungen/`, Ordner 0700, Dateien 0600), eine je Tag, eine vorhandene wird nie
überschrieben, behalten wird nach `core/sicherung/rotation.ts` (7 täglich, 4 wöchentlich,
3 monatlich, 2 quartalsweise, 2 halbjährlich, jährlich ohne Ende) über denselben Use-Case
(`sicherungPflegen`). Die Naht trägt die Umsetzung (`sicherung`, `stichtag`), also läuft sie
über denselben `getDb`-Weg wie in der App.

**Zwei Zeitpunkte:**

- **Beim Start, VOR den Migrationen** — der Fall, für den es Sicherungen gibt. Eine NEUE
  Datei wird davor nicht gesichert: es gäbe nichts zu sichern, aber eine leere Sicherung mit
  dem Namen von heute, und der Zeitgeber hielte den Tag dann für erledigt. (Die App sichert
  auch eine frische Datei; sie startet täglich neu, der Server nicht.)
- **Einmal je Kalendertag im Betrieb.** Der Server läuft wochenlang, ein Start je Tag fällt
  weg. Ein Zeitgeber im Prozess (kein externer Dienst) sieht alle 15 Minuten nach, ob es für
  den Tag eine gibt, und legt sie sonst an. Der Tag ist der in Berlin (`mcp/heute.ts`), der
  Container läuft in UTC; die Uhr kommt von `LeitungOptionen.jetzt`. Er hält den Prozess
  nicht am Leben und endet in `herunterfahren` vor dem Schliessen der Datenbank.

**Wie die Kopie entsteht, gemessen:** `VACUUM INTO` auf der offenen Verbindung. Es schreibt
einen in sich stimmigen Stand samt WAL und verschlüsselt ihn mit dem Schlüssel der
Verbindung (SQLCipher 4); die Sicherung öffnet sich mit dem Schlüssel des Servers, ohne ihn
oder mit einem falschen nicht, und trägt keinen „SQLite format 3“-Kopf (`sicherung.test.ts`).
`db.backup()` der Bibliothek scheidet aus: es bricht mit „incompatible source and target"
ab, weil es ein Ziel ohne Chiffre anlegen würde — die Sicherung läge im Klartext da. Eine
Dateikopie nähme das WAL nicht mit. Geschrieben wird erst unter einem vorläufigen Namen und
dann umbenannt: ein Abbruch hinterlässt keine Datei, die der nächste Lauf für die Sicherung
des Tages hielte. Das Anlegen läuft in der Warteschlange: kein Schreibvorgang mittendrin.

**`/health` meldet `sicherungHeute`** (ja/nein, kein Name, kein Pfad). Eine fehlende
Sicherung macht den Server nicht „ungesund": ein Neustart durch den HEALTHCHECK hülfe ihr
nicht. Ein Fehlschlag steht als Zeile im Log („Tagessicherung nicht möglich (<Art>)“, ohne
SQLite-Meldung, die Pfade tragen kann) und wird beim nächsten Takt wiederholt; im Log steht
sonst nur der Dateiname der Sicherung.

**Was das NICHT leistet:** die Sicherungen liegen im selben Volume wie der Bestand. Sie
schützen vor Fehlern der Software (Migration, Bedienfehler), nicht vor dem Verlust der
Karte oder des Rechners — dafür bleibt die Sicherung nach AUSSEN (Abschnitt 6 der
`README.md`) ein offener Punkt. Ohne den Schlüssel sind sie wertlos, und der liegt nicht im
Volume (so gewollt).

## Die Leitung (Stufe 2a)

Drei Wege, alle nur `POST`, alle mit dem Kopf `x-mm-leitung` (die Version, s. u.):

- `POST /api/anmelden` mit `{"geraetename": "…"}` — ohne Token. Legt ein Gerät **wartend**
  an und gibt `token` und `freigabecode` zurück. Das Token tut nichts, bis der Betreiber
  freigibt.
- `POST /api/aufruf/<name>` mit `Authorization: Bearer <token>` (Desktop-App) oder dem Cookie
  des Fensters — der Körper ist die Argumentliste des Aufrufs, die Antwort seit Version 11 ein
  Umschlag `{ergebnis, aenderung}`, beides in der Kodierung unten (zum Umschlag „Die
  Änderungsmeldung“ unten).
- `POST /api/abmelden` — löscht das Cookie dieses Browsers (siehe „Das Fenster“).

`GET /health` bleibt offen und ohne Zahlen aus dem Bestand; er meldet zusätzlich `leitung`.

**Aufrufe statt SQL.** Über die Leitung gehen Use-Case-Aufrufe aus `adapters/dienste.ts`,
nie Abfragen: der Server ruft die Funktion `name` aus `dienste` mit der Argumentliste, wie es die Oberfläche lokal
tut. Ein Gerät, das SQL schicken dürfte, läse alles, was im Bestand steht — und mit
Stufe 3 steht dort die PIN des Bankzugangs und die Produktnummer. Ein Aufruf liefert, was
ein Use-Case für die Oberfläche zusammenstellt, und kein Aufruf liefert ein Geheimnis
zurück. Seit 3b gehen auch die Bankzugänge und ihre Zuordnungen über die Leitung — dazu
„Geheimnisse des Bankabrufs“.

**Die Erlaubt-Liste.** Welche Aufrufe gehen, steht in `src/adapters/leitung/aufrufe.ts`:
`ERLAUBT` (ausdrücklich) und `AUSGESCHLOSSEN` (je mit einem Satz Grund). `aufrufe.test.ts`
wird rot, wenn ein Export von `dienste.ts` in keiner der beiden steht, in beiden oder wenn
ein Eintrag auf keinen Export zeigt — **ein neuer Use-Case wird nie still über die Leitung
erreichbar**, er braucht eine Entscheidung. Ausgeschlossen ist, was eine Funktion als
Argument nimmt oder liefert (Bankabruf mit `TanFrager`), was an Tauri, Dateien oder dem
Schlüssel der Desktop-App hängt (Passphrase, Zeitsperre; der Export geht über die Verwaltung), der Updater der App und
der Bankabruf (seit 3c ein eigener Weg: Aufträge, „Der Abruf auf dem Server“). Die Bankzugänge selbst sind seit 3b
erlaubt (unten). Ein Aufruf, der nicht in `ERLAUBT` steht, antwortet 404,
ein ausgeschlossener 403.

**Die Kodierung** (`src/adapters/leitung/kodierung.ts`, von Client und Server benutzt) ist
getaggtes JSON: `Map`, `Set`, `Date`, `undefined`, `BigInt`, `NaN` und `-0` tragen ein
Objekt `{"$mm": "…"}`; ein Objekt, das selbst einen Schlüssel `$mm` hat, geht eingepackt,
damit es nicht mit einem Tag verwechselt wird. Ein `FachlicherFehler` kommt mit Code und
Werten (Status 422) und bei der Gegenseite als `FachlicherFehler` an — die Oberfläche
übersetzt ihn über den Code, genau wie lokal. Jeder andere Fehler (Status 500) verlässt den
Server nur als „Interner Fehler": sein Text kann einen Wert aus dem Bestand tragen, sein
Stacktrace Pfade. Der Text bleibt im Protokoll, die Argumente stehen nirgends.

**Die Version** (`LEITUNG_VERSION`, `src/adapters/leitung/version.ts`) ist eine ganze Zahl.
Der Client schickt sie bei jedem Aufruf; der Server nimmt die eigene und die vorige an und
antwortet sonst 426 — mit beiden Versionen im Körper, damit der Client sagen kann, wer
aktualisieren muss. **Wer die Bedeutung eines Aufrufs ändert** (ein Argument, ein Ergebnis,
eine Regel dahinter) **oder die Kodierung, hebt die Version.** Weil der Server die vorige
mitversteht, lassen sich Server und Geräte nacheinander aktualisieren; ein Handy
aktualisiert sich nie zugleich mit dem Pi.

**Version 2 nimmt die vorige NICHT an — die erste Ausnahme, am 2026-12-06 vom Eigentümer
entschieden** (`OHNE_VORGAENGER` in `version.ts`). Mit ihr liefern `uebersicht`,
`budgetbereich` und `ruecklagen` nur noch, was der Bildschirm sofort zeigt; bis dahin trugen
sie die Sicht über jede Buchung des Bestands mit (dazu Zeilenkontext und zwei Auswahllisten),
und die Oberfläche rechnete daraus selbst weiter — im Server-Betrieb ging so bei jedem
Öffnen dieser Bereiche der ganze Kontoauszug über die Leitung und musste am Handy ausgepackt
werden. Was die Oberfläche dazu nachfragt, sind eigene, kleine Aufrufe (`budgetmonat`,
`budgetverlauf`, `budgetzeilen`, `buchungLaden`, `ruecklageVerlauf`, `ruecklagezeilen`,
`abschlussvorschau`, `buchungswahl`, `kaufsuche`). Die vorige Form weiter zu bedienen hiesse,
die dicken Sichten als zweiten Weg zu behalten, und genau sie sollten aus der Leitung
verschwinden. Ein Gerät mit Version 1 bekommt deshalb 426 und meldet „App zu alt“; Version 1
war nur auf Vorabständen unterwegs.

**Version 3 nimmt die vorige ebenso NICHT an — die zweite Ausnahme, am 2026-12-07, aus
demselben Grund.** `konten` trug bis dahin jede Buchung, jeden Beleg, jeden Lauf, die
Einordnungen und die Dublettenurteile des Bestands, und der Kontoauszug rechnete daraus
Register, Filter und Seiten selbst; `herkunft` trug die Rohzeilen aller Konten. Jetzt
liefert `konten` nur die Kontoliste mit Stand, Abgleich, Depotstand und Vormerkungen, und
das Gebuchte kommt seitenweise und gefiltert am Ort der Daten (`kontoauszug`,
`dublettenvergleich`, `herkunftszeilen`, `herkunftslaeufe`). Ein Gerät mit Version 2 rechnete
auf Felder, die es nicht mehr gibt, und bekommt 426. Version 2 stand bis dahin in keiner
ausgelieferten Fassung.

**Version 4 nimmt die vorige ebenso NICHT an — die dritte Ausnahme, am 2026-12-07, aus
demselben Grund.** `buchungsdetail` trug bis dahin jede Buchung, jeden Beleg, jeden Lauf, jede
Dublettenfreigabe und die Einordnung aller Buchungen, und der Buchungsdialog suchte sich
daraus die eine Zeile samt Gegenbein, Dublette und Kandidaten selbst heraus. Jetzt nimmt es
die Frage (Buchung und/oder Entwurf) und liefert, was der Dialog über diese Zeile zeigt, samt
den Auswahlen der Maske; die Gegenseiten einer Umbuchung kommen aus `gegenbeinkandidaten`
und `paarungskandidaten`. Ein Gerät mit Version 3 riefe `buchungsdetail` ohne Frage auf und
bekommt 426; Version 3 stand in keiner ausgelieferten Fassung.

**Version 5 nimmt die vorige ebenso NICHT an — die vierte Ausnahme, am 2026-12-07, aus
demselben Grund.** `analyse` trug bis dahin die ganze Analysebasis (jede Buchung, jeden Beleg,
Verträge, Budgets, Rücklagen, den Vermögensbestand), und die Oberfläche rechnete daraus jedes
Register selbst; `depots` trug die ganze Wertreihe jedes Depots. Jetzt fragt jedes Register mit
Zeitraum oder Auswahl nach (`analysekopf`, `analyseverlauf`, `analysekosten`,
`analyseaufschluesselung`, `analysebuchungen`, `analysekategorien`, `analyseausblick`,
`analyseplanrechnung`, `analysebefunde`, `analyseungeplant`, `analysebericht`,
`depotentwicklung`), `analyse` ist weg, und `depots` liefert den Stand je Depot ohne Reihe.
Ein Gerät mit Version 4 riefe `analyse` auf und läse in der Übersicht eine Reihe, die es nicht
mehr gibt; es bekommt 426. Version 4 stand in keiner ausgelieferten Fassung.

**Version 6 nimmt die vorige ebenso NICHT an — die fünfte Ausnahme, am 2026-12-07, aus
demselben Grund.** `vertraege` trug bis dahin je Vertrag alle zugeordneten Zahlungen und alle
Zuordnungskandidaten, und der Vertragsdialog holte mit `spuren` und `vertragszuordnungen` jede
Zahlungsspur und jede Zuordnung des Bestands, um Probe und Merkmalsvorschlag selbst zu rechnen.
Jetzt fragt der Bildschirm nach (`vertragszahlungen`, `zuordnungsvorschlaege`,
`erkennungsprobe`, `merkmalsvorschlag`); `spuren`, `vertragszuordnungen` und
`vertragszuordnungenAbgleichen` sind weg. Ein Gerät mit Version 5 riefe beim Öffnen eines
Vertrags `spuren` auf und bekommt 426. Version 5 stand in keiner ausgelieferten Fassung.

**Version 7 nimmt die vorige ebenso NICHT an — die sechste Ausnahme, am 2026-12-07, aus
demselben Grund.** Die Review-Inbox holte bis dahin mit `umsaetze` jeden Beleg des Bestands,
mit `offeneUmsaetze` und `importLaeufe` den Stapel und die Läufe und mit `kategorisierung` die
Quellen der Kategorisierungskette samt Modell, und rechnete Stapel, Dublettenverdacht und die
Begründung eines Vorschlags selbst. Jetzt liefert `inbox` eine Seite mit Verdacht und
Begründung je Zeile und den Zählern über die ganze Inbox, `weggelegte` den Rückweg
seitenweise; `inboxVerbuchen` und `inboxRestVerwerfen` schreiben über die ganze Inbox, und
das Anlegen eines Online-Kontos fragt mit `letzterBelegtag` je Konto nach dem jüngsten
Belegtag. Alle vier alten Aufrufe sind weg. Ein Gerät mit Version 6 riefe beim Öffnen der
Inbox `offeneUmsaetze` auf und bekommt 426. Version 6 stand in keiner ausgelieferten Fassung.

**Version 8 nimmt die vorige ebenso NICHT an — die siebte Ausnahme, am 2026-12-07, aus
demselben Grund.** Die Werkbank des Trainings holte bis dahin mit `trainingsdaten` das ganze
Trainingsmaterial (jedes Beispiel, das Vokabular mit der Verteilung jedes Worts), mit
`modellStand` das Modell samt Gewichten, mit `laufhistorie` jede Vorhersage der letzten Läufe
und mit `modellTrainieren` die ganze Bewertung; daraus rechnete sie Wortbestand,
Verwechslungsmatrix und die Übergänge eines Abgleichs selbst. Jetzt liefert `trainingsdaten`
nur Zahlen über das Material, `wortbestand` eine Seite der Wörter (gefiltert und sortiert am
Ort der Daten), `modellStand` und `laufhistorie` kommen ohne Gewichte und Vorhersagen,
`modellTrainieren` liefert Matrix und Paare fertig, und die Zeilen hinter einem Paar fragt die
Karte mit `verwechslungszeilen` nach. `kategorieAbgleichVorschau` lieferte jede einzelne
Änderung des Plans, und `kategorieAbgleichAnwenden` nahm ihn ganz zurück; jetzt kommen
Zahlen, Übergänge und eine Kennung des Plans, `kategorieAbgleichAnwenden` nimmt nur die
Kennung, rechnet den Plan am Ort der Daten neu und schreibt nichts, wenn er inzwischen ein
anderer ist. Ein Gerät mit Version 7 läse an
`trainingsdaten` Felder, die es nicht mehr gibt, und bekommt 426. Version 7 stand in keiner
ausgelieferten Fassung.

**Version 9 nimmt die vorige ebenso NICHT an — die achte Ausnahme, am 2026-12-13, aus
demselben Grund.** Der Kontoauszug lud nach jeder Änderung Kontoliste und alle geladenen
Seiten neu, auch wenn nur der Prüf-Marker einer Zeile weg war, und jede Zeile trug neben der
Buchung die Registerzeile des Kerns mit denselben Feldern noch einmal, dazu den
Verwendungszweck, den nur die Suche am Ort der Daten braucht. Jetzt trägt eine Zeile von
`kontoauszug` die Buchung, `saldo` und `zukuenftig`, und `kontoauszugzeilen` (Konto,
Kennungen, Tag) liefert einzelne Zeilen, gerechnet wie eine Seite — der Bildschirm ersetzt
damit nach dem Prüf-Marker eine Zeile. Ein Gerät mit Version 8 läse an jeder Zeile `zeile`,
das es nicht mehr gibt, und bekommt 426. Version 8 stand in keiner ausgelieferten Fassung.

**Version 10 nimmt die vorige ebenso NICHT an — die neunte Ausnahme, am 2026-12-13, aus
demselben Grund.** `konten` trug bis dahin neben der Kontoliste den ganzen Kategorienbaum,
die Kontonamen und die Vormerkungen aller Konten, und jede Zeile den jüngsten Anker, die
Lücken zwischen allen Ankern, den Vorschlag für den Anfangsbestand und die Positionen ihres
Depots — nach jeder Änderung neu, obwohl der Kontoauszug davon nur den Baum (einmal) und
Vormerkungen und Depot des gewählten Kontos zeigte, Lücken und Vorschlag gar nicht (die
zeigt der Abgleich). Jetzt trägt eine Zeile Konto, Bewegungen, Stand, `online`, die
Abweichung am jüngsten Anker und am Depot-Konto den zuletzt gemeldeten Wert; neu sind
`kontodetail` (ein Konto: Vormerkungen, Depot mit Positionen) und `kategorienliste` (der
Baum allein). Ein Gerät mit Version 9 läse Kategorien und Vormerkungen aus `konten`, die es
nicht mehr gibt, und bekommt 426. Version 9 stand in keiner ausgelieferten Fassung.

**Version 11 nimmt die vorige ebenso NICHT an — die zehnte Ausnahme, am 2026-12-13.** Jede
200 auf `/api/aufruf` trägt seit ihr einen Umschlag mit der Änderungsmeldung (nächster
Absatz), und `kontoauszugzeilen` nimmt den Filter des Bildschirms (Konto, Kennungen, Filter,
Tag) und liefert die passenden Zeilen mit ihrer Stelle unter den Treffern samt Kopf statt
einer Liste. Ein Gerät mit Version 10 läse den Umschlag als Ergebnis, und jede Ansicht bräche
ab; es bekommt 426. Version 10 stand in keiner ausgelieferten Fassung.
Ab Version 12 gilt wieder die Regel oben — jede Ausnahme gilt nur für sich (`aufrufe.test.ts`).

**Die Änderungsmeldung im Umschlag** (seit Version 11). Der Server legt jedem Ergebnis bei,
was der Aufruf geändert hat (`application/aenderungsmeldung.ts`; `null` bei einem lesenden).
Sie entsteht am Ort der Daten: `adapters/dienste.ts` schreibt an den Ports mit, was ein Weg
berührt, und hängt die Meldung an das Versprechen des Aufrufs (`meldungZu` in
`adapters/aenderungen.ts`); `leitung.ts` liest sie dort, wie die Tür der Desktop-App lokal.
Gründe, je einer:

- **Ein Umschlag statt eines geänderten Rückgabewerts:** die Use-Cases und ihre Aufrufer
  bleiben, wie sie sind, und lokal und über die Leitung gilt dieselbe Form.
- **Am Versprechen, nicht in einer Variable des Prozesses:** zwei Aufrufe, die nebeneinander
  laufen (zwei Geräte, oder ein Gerät mit zwei Anfragen), vermischen ihre Meldungen nicht.
  `server/leitung.test.ts` vergleicht die Meldung über das Netz mit der im Prozess.
- **Der Client verteilt sie vor dem Ergebnis** (`leitung/weiche.ts`) an EINEN Empfänger der
  Oberfläche (`dienstzugang.ts`, `beiAenderung`); die Oberfläche fragt danach nur neu, was die
  Meldung betrifft. Gespeichert wird sie nirgends — kein Bestand auf dem Gerät, kein Abgleich.
- **Ein Abrufauftrag hat keinen Umschlag** (`/api/abruf/*`): nach `fertig` gilt die Meldung,
  die der Weg je Name trägt (beim Abruf „alles kann sich geändert haben“).

**Anmeldung per Gerätetoken, Freigabe am Server.** Der Server hat keinen Nutzer, der sich
ausweist, und Tailscale sagt nur, wer den Port erreicht, nicht wozu. Ein Gerät meldet sich
deshalb selbst an und zeigt den `freigabecode` an; der Betreiber gibt es **an der
Kommandozeile des Servers** frei — oder, seit Stufe 3a, ein Gerät mit dem Recht `verwalten`
(Abschnitt „Server verwalten“). Das wartende Gerät kann sich nicht selbst freigeben, und
das ist der Zweck; das erste Verwaltungsgerät bestimmt der Betreiber am Server.

```bash
docker exec <container> node server.mjs geraete liste
docker exec <container> node server.mjs geraete freigeben ABC-DEF
docker exec <container> node server.mjs geraete widerrufen 9475e43e
docker exec <container> node server.mjs geraete passkey-zuruecksetzen 9475e43e   # Passkeys eines Fensters löschen
```

`widerrufen` nimmt die Kennung aus der Liste oder ihren Anfang (mindestens vier Zeichen,
eindeutig). Der Befehl öffnet die Datenbank als zweiter Prozess mit demselben Schlüssel
aus derselben Datei, fährt keine Migration und legt keine Datei an.

Was dabei gilt, jeweils mit Grund:

- **Nur der SHA-256 des Tokens wird gespeichert** (Tabelle `geraet`, Migration 92; Art und Rechte seit 93), nie das
  Token. Es ist 32 zufällige Bytes; ein Salz oder eine Dehnung wie bei einer Passphrase
  brächte nichts. Wer die Datei samt Schlüssel hat, kann sich damit nicht als Gerät
  ausgeben. Die Desktop-App legt die Tabelle mit an (eine Migrationskette verzweigt nicht)
  und benutzt sie nie.
- **Jeder Aufruf prüft** das Token gegen einen freigegebenen, nicht widerrufenen Eintrag.
  Kein Token, ein falsches, ein wartendes und ein widerrufenes Gerät bekommen dieselbe 401,
  Byte für Byte: die Antwort sagt nicht, ob es das Gerät gibt. `zuletzt_am` wird höchstens
  einmal je Minute fortgeschrieben, damit nicht jeder lesende Aufruf schreibt.
- **Wartende sind begrenzt** (fünf gleichzeitig, je eine Stunde): wer den Port erreicht, kann
  sonst die Tabelle füllen. Die Grenze gilt in EINEM Statement — erst zählen, dann einfügen
  liesse zwei gleichzeitige Anmeldungen beide durch. Das heisst auch: wer den Port erreicht,
  kann die Plätze belegen und eine echte Anmeldung eine Stunde lang aussperren; dagegen
  hilft Tailscale, nicht diese Tabelle.
- **Der Freigabecode ist ein kurzer Name** (sechs Zeichen ohne 0, 1, I, O), kein Passwort:
  erraten lässt er sich nicht anonym, weil Freigeben die Kommandozeile oder ein angemeldetes
  Verwaltungsgerät verlangt — und dort ist das Raten begrenzt (`sperre.ts`). Er steht nur,
  solange das Gerät wartet, in keinem Protokoll und nicht in der Liste (er gehört dem Gerät,
  der Betreiber vergleicht ihn mit dem, was das Gerät zeigt).
- **Reihenfolge der Prüfungen:** Methode (405), Anmeldung (401), Version (426), Inhaltstyp
  (415), Aufruf (404/403), Körpergrösse (413), Kodierung (400). Wer nicht angemeldet ist,
  erfährt nichts über die Aufrufe, und sein Körper wird nicht einmal gelesen.
- **Teure Aufrufe stehen im Protokoll** (`aufrufMessen`): ab 200 ms oder 256 kB eine Zeile mit
  Name, Zeit im Use-Case und wie viel davon in der Datenbank gelesen wurde, Zeit der Kodierung
  und Grösse der Antwort, nie Argumente oder Inhalt. Darunter nicht, weil Docker sein Log nicht
  von selbst rotiert. Getrennt, weil ein Gerät aus drei Gründen langsam wird: ein Aufruf liest
  lange (dann hilft der Lesespeicher, unten), er rechnet lange, oder er schickt viel (dann
  kosten Übertragung und Auspacken am Gerät, nicht der Server). Die Lesezeit zählt nur, was
  eine Abfrage IN der Warteschlange braucht, nicht das Warten davor (`lesezeit.ts`): sonst
  zählten gleichzeitige Abfragen eines Use-Cases die Wartezeit aufeinander doppelt.
- **Der Körper ist begrenzt** (413; auch ohne `Content-Length` zählt der Server mit), nur
  `application/json`.
- **CORS gibt es nur für die Herkünfte der Desktop-App** (`tauri://localhost`,
  `http://tauri.localhost`, `https://tauri.localhost`) und für die, die der Betreiber in
  `MM_HERKUNFT` nennt (für `npm run tauri dev`: `http://localhost:1420`). Die Vorabfrage
  `OPTIONS` auf `/api/*` antwortet 204 mit Methode `POST` und den Köpfen `authorization`,
  `content-type` und `x-mm-leitung`; jede andere Herkunft bekommt dieselbe leere Antwort
  ohne CORS-Köpfe, ebenso alles ausserhalb von `/api/` (`/health`). Die Antwort nennt die
  Herkunft, nie `*`, und `Vary: Origin`. Es ist keine Sicherheitsgrenze, sondern
  das Durchlassen der eigenen App: die Desktop-App ruft mit dem Token im Kopf, und das hat
  keine fremde Seite; das Cookie des Fensters bekommt nie ein `allow-credentials` und geht
  deshalb nie an eine fremde Herkunft. Dass die Freigabe erst mit dem Client kam, war
  Absicht — sie lässt sich nachziehen, aber nicht zurücknehmen, wenn sich jemand darauf
  verlassen hat.
- **Aufrufe laufen nebeneinander, die Naht hintereinander.** Zwei Anfragen können zwischen
  zwei Datenbankzugriffen eines Use-Cases dazwischenfahren; jede Transaktion ist trotzdem
  ein Block (`transaktion`). Ein Use-Case, der über mehrere `await`s „lesen, dann
  schreiben" meint, hat dasselbe Problem mit zwei Fenstern, ob lokal oder hier.

## Server verwalten (Stufe 3a)

Freigeben, Widerrufen und Agenten anlegen gingen anfangs nur am Server (`moneymanager-geraete`,
mit sudo). Jetzt geht es auch aus der App, von einem Gerät mit dem Recht `verwalten`. Die
Kommandozeile bleibt: sie ist der **Anker** und der Notausgang.

**Das Recht `verwalten`** (Art `geraet`, in der Spalte `geraet.rechte`) ist das stärkste, das es
gibt: wer es hat, kann jedem den Bestand öffnen. Kein Gerät vergibt es sich selbst — das ERSTE
bestimmt der Betreiber am Server:

```bash
docker exec <container> node server.mjs geraete freigeben ABC-DEF --verwalter
docker exec <container> node server.mjs geraete rechte 9475e43e verwalten   # schon freigegeben
docker exec <container> node server.mjs geraete rechte 9475e43e keine       # wieder nehmen (nur Geräte)
```

**Das Server-Passwort** deckt die heiklen Aktionen zusätzlich: Verwalter ernennen oder
entziehen, Rechte ändern, Agent anlegen (es gibt ein Token heraus) — und mit Stufe 3b
Geheimnisse setzen (Produktnummer, PIN). Warum zusätzlich: ein gestohlenes, entsperrtes Handy
wäre sonst mehr als ein Lesezugang; der Dieb vergäbe sich einen eigenen, den man nicht findet.
Das Passwort steht nicht auf dem Gerät, sondern im Kopf des Betreibers.

- **Gesetzt wird es nur am Server** (`node server.mjs passwort-setzen`, im Betrieb
  `sudo moneymanager-passwort`), nie über das Netz: ein Weg dorthin wäre ein Weg, es mit einem
  gestohlenen Gerät zu ersetzen. Es kommt von einem Terminal ohne Echo (zweimal) oder aus
  stdin — nie als Argument (Prozessliste), nie aus der Umgebung (`docker inspect`).
  Mindestens 12 Zeichen.
- **scrypt** (`node:crypto`, keine Abhängigkeit), N = 2^16, r = 8, p = 2, Salz 16 Bytes: die
  zweite Empfehlung von OWASP, 64 MiB je Prüfung — bei 512 MiB Container-Grenze tragbar, und
  gleichzeitig prüfen wenige, weil Fehlversuche begrenzt sind. Die Parameter stehen im Wert
  (`scrypt$N$r$p$salz$hash`) und werden beim Prüfen gelesen, aber gedeckelt: eine
  untergeschobene Zeile mit absurdem N zwingt den Server nicht in den Speicher, sie gilt als
  falsch. Der Vergleich ist zeitkonstant (`timingSafeEqual`).
- **Tabelle `server_geheimnis`** (Migration 94): `name` (Schlüssel), `wert`, `geaendert_am`.
  Schlüssel-Wert, damit 3b nur Einträge braucht und keine Migration: die Produktnummer und
  die PINs müssen BENUTZT werden und liegen im Klartext in der verschlüsselten Datenbank, das
  Passwort wird nur GEPRÜFT und liegt als Hash dort (`geheimnisse.ts` kennt nur Lesen und
  Schreiben, nie Auflisten). Die Desktop-App legt die Tabelle mit an und benutzt sie nicht.
- **Ohne gesetztes Passwort sind die heiklen Aktionen gesperrt**, mit der Meldung, wie man es
  setzt — nie offen. „Noch keins“ darf nie „keine Prüfung“ heissen.
- **Fehlversuche** (`sperre.ts`): fünf in 15 Minuten, dann ist das Gerät 15 Minuten gesperrt —
  auch für das richtige Passwort, sonst wäre die Sperre nur ein Hinweis. Je Gerät, nicht je
  Adresse (hinter `tailscale serve` haben alle dieselbe), im Speicher (ein Neustart hebt sie
  auf; der Neustart ist ein Eingriff des Betreibers). Dieselbe Bremse gilt für den
  Freigabecode, den ein Verwaltungsgerät tippt: sechs Zeichen sind erratbar, sobald es einen
  Weg gibt, sie zu raten.

**Die Endpunkte** (`verwaltung.ts`, Formen in `src/adapters/leitung/verwaltungsform.ts`), alle
`POST` mit JSON, Token oder Cookie wie die Leitung, **nicht** über `dienste`:

| Aktion | Körper | verlangt |
|---|---|---|
| `ich` | — | jedes angemeldete Gerät; Antwort: Kennung, Rechte, ob das Passwort gesetzt ist (nur Verwaltern) |
| `geraete` | — | `verwalten`; Liste ohne Token, Hash und Freigabecode |
| `freigeben` | `{code}` | `verwalten`; ein Fehlversuch zählt |
| `widerrufen` | `{kennung}` | `verwalten`; ist das Ziel ein Verwalter: Passwort |
| `rechte` | `{kennung, rechte, passwort}` | `verwalten` + Passwort, immer |
| `agent-anlegen` | `{name, rechte, passwort}` | `verwalten` + Passwort; das Token steht in dieser einen Antwort |
| `passkey-zuruecksetzen` | `{kennung, passwort}` | `verwalten` + Passwort, immer; löscht die Passkeys eines Geräts (siehe „Das Fenster“, App-Sperre) |
| `export-konfiguration` · `export-bestand` | `{passwort}` | `verwalten` + Passwort, immer; Antwort `{name, typ, inhalt}` (Abschnitt „Exporte über die Verwaltung“) |

Ohne Anmeldung (oder mit dem Token eines Agenten) 401, wie an der Leitung dieselbe Antwort für
jedes unbekannte Token; ohne Recht 403 `keinRecht`. Die Fehler tragen `{fehler: <code>,
meldung}` (`passwortNichtGesetzt`, `passwortNoetig`, `passwortFalsch` je 403, `gesperrt` 429 mit
`wartenSekunden`, `letzterVerwalter` 409, `unbekannt` 404, `ungueltig` 400). Dieselbe Härte
und Reihenfolge wie die Leitung (Methode, Anmeldung, Version, Inhaltstyp, Aktion, Recht,
Körpergrösse 4 KiB, JSON), CORS und Vorabfrage erledigt die Leitung für ganz `/api/`.

- **Die Liste zeigt den Freigabecode nicht.** Man tippt den Code ein, den das NEUE Gerät
  anzeigt: das ist der Schutz gegen ein fremdes wartendes Gerät, das sich in die Liste
  gedrängt hat — ein Antippen in der Liste würde nur bestätigen, was man nicht geprüft hat.
- **Das letzte Verwaltungsgerät sperrt sich nicht aus.** Die Bedingung steht im selben
  Statement wie die Änderung (`verwalterBehalten`): zwei Verwalter, die sich gleichzeitig
  entziehen, kämen sonst beide durch. Am Server (Befehl) gilt sie nicht — dort sitzt der
  Betreiber, der das Recht jederzeit neu vergibt.
- **`ich` ist die eine Ausnahme von „alles verlangt `verwalten`“:** ein Gerät muss erfahren
  können, ob es verwalten darf, um den Abschnitt zu zeigen oder zu verbergen; die Antwort
  betrifft nur es selbst.
- **Im Protokoll stehen Namen (wer hat wen freigegeben), nie Token, Passwort oder Code.**
- Die Oberfläche zeigt den Abschnitt nur mit dem Recht und nur, wenn die App ohnehin mit dem
  Server arbeitet (Schalter an) oder im Fenster läuft: die App klopft nicht von selbst an.

## Exporte über die Verwaltung

Entschieden am 2026-12-06. Im Server-Betrieb zeigt die App den Bestand des Servers, und ohne
einen Weg dorthin könnte der Eigentümer nach dem Umzug nicht mehr exportieren. Beide Exporte
(Konfiguration und Bestand) gehen deshalb über `POST /api/verwaltung/export-konfiguration` und
`export-bestand`, **nicht** über die Leitung: `konfigurationExport` und `bestandExport` bleiben in
`AUSGESCHLOSSEN`, und ein Aufruf, den jedes freigegebene Gerät ohne Weiteres ruft, wäre ein Weg,
den ganzen Bestand auf ein Gerät zu ziehen.

- **Recht `verwalten` und Server-Passwort, immer** — dieselbe Prüfung und dieselbe Sperre gegen
  Fehlversuche wie `agent-anlegen` (die Zähler sind EINE Sperre je Gerät: wer sich am Passwort
  verraten hat, kommt auch an keinen Export). Der Grund: ein Export holt den Bestand in einem
  Rutsch auf ein Gerät, und ein gestohlenes, entsperrtes Handy soll das nicht können. Ein
  Agent-Token und ein gesperrtes Fenster kommen schon am Tor nicht durch.
- **Der Inhalt entsteht in TypeScript, Rust schreibt nur die Datei** (`export_schreiben`). Beide
  Use-Cases enden in `ExportZiel.schreiben(name, inhalt)`; `adapters/persistence/exportdatei.ts`
  verdrahtet sie einmal mit den Repositories. `dienste.ts` ruft sie mit dem Tauri-Ziel, der
  Server mit einem Ziel, das Namen und Inhalt nur festhält (`exportdateiErzeugen`). Es gibt keine
  zweite Implementierung der Form; `server/export.test.ts` vergleicht den Inhalt des Servers mit
  dem, was die App lokal an Tauri übergibt.
- **Der Server schreibt keine Datei.** Die Datei gehört auf das Gerät, das exportiert: die
  Desktop-App schreibt sie über dasselbe Tauri-Kommando wie lokal (Download-Ordner, einfacher
  Dateiname), das Fenster bietet einen Download an (Blob und Link mit `download`,
  `leitung/download.ts`).
- **Der Name** ist `<art>-<Dateiname der Datenbank ohne .db>-<Tag>.json` (`LeitungOptionen.exportKennung`):
  so unterscheiden sich Exporte zweier Server, wie die Kennung in der App den Spielstand vom
  echten Bestand trennt.
- **Die Antwort ist begrenzt: 64 MiB** (`EXPORT_MAX_BYTES`), darüber 413 `exportZuGross`. Gestreamt
  wird nicht: der Use-Case baut die Datei ohnehin als Zeichenkette im Speicher, und der Client
  braucht sie ganz (ein Blob oder ein Tauri-Aufruf), ein Strom sparte also auf keiner Seite
  Speicher. Die Grenze schützt den Pi (512 MiB Container-Grenze, die Zeichenkette liegt mehrfach
  vor: Text, Antwort, Puffer) und ist um ein Vielfaches grösser als ein Haushaltsbestand. Wird sie
  je erreicht, ist Streamen eine eigene Entscheidung. Die 4-KiB-Grenze betrifft nur den Körper
  der Anfrage.
- **Nichts davon im Protokoll.** Es steht nur „Gerät <Name> hat den Export <Art> geholt (<Zeit>)“,
  nie der Inhalt, der Dateiname oder das Passwort. Die Antwort trägt `cache-control: no-store`.
- **In keinem Export stehen Geräte, Passkeys oder Geheimnisse:** die Use-Cases kennen weder
  `geraet`, `geraet_passkey`, `einstellung` noch `server_geheimnis` (`server/export.test.ts` hält es fest).
- **Der Import der Konfiguration** (`konfigurationImport`) läuft unverändert über die Leitung: er
  legt nur Kategorien an und zieht nichts heraus.
- **Die Oberfläche:** die Export-Karten fragen mit `ich` nach dem Recht; ohne es ist der Knopf
  ausgegraut und sagt warum, mit ihm öffnet er den Passwortdialog der Verwaltung
  (`ui/einstellungen/ExportKnopf.tsx`).

## Die Produktnummer trägt der Betreiber ein

Entschieden am 2026-12-06. Der Server bringt die Produktregistrierungsnummer der DK **nicht
mit** — nicht im Repo, nicht im Bündel, nicht im Image, nicht in der CI. Wer ihn betreibt,
trägt in einer Verwaltung des Servers eine Nummer ein, für die er berechtigt ist; ohne sie
ist der Abruf gesperrt, alles andere läuft. Das ist dieselbe Produktgrenze wie beim Fork
der Desktop-App (Skill `ausliefern`): wer selbst baut, hat keine Nummer und braucht eine
eigene. Die Desktop-App bleibt, wie sie ist — dort steckt die Nummer zur Bauzeit aus dem
Repository-Secret.

Wie sie gehalten wird:

- **Im verschlüsselten Bestand**, wo auch die PIN des Bankzugangs hinkommt — nicht als Datei neben
  dem Container, nicht als Umgebungsvariable. Wer die Datenbank ohne Schlüssel hat, hat
  auch die Nummer nicht.
- **Nur schreiben, nie zurücklesen.** Die Verwaltung zeigt „hinterlegt" oder „fehlt" und
  lässt sie ersetzen oder löschen; die Nummer selbst geht nach dem Eintragen nie wieder
  über die Leitung. Sie geht genau einmal hin, beim Eintragen, über Tailscale.
- **Nur nach der Anmeldung** (Stufe 2) — die Verwaltung ist ein Endpunkt wie jeder andere
  und kommt nicht vor ihr.
- **In keinem Export und keinem Protokoll.** Konfigurations- und Bestandsexport lassen sie
  aus; ein Fehler beim Abruf nennt sie nicht.

Die beiden Sperren gegen die `.env` (`envDir: false` im Bündel, die Positivliste des
Docker-Kontexts) bleiben stehen: dass der Server keine Nummer mitbringt, soll nicht davon
abhängen, ob auf dem Bau-Rechner zufällig eine liegt.

## Der Weg nach draussen (3e)

Der Bankabruf (3c) braucht EINEN Weg hinaus, und der ist ein **Vermittler auf dem Rechner**
(Forward-Proxy, `tinyproxy` aus Debian, `haertung/vermittler.conf`), nicht ein Loch in der Sperre.
Die Gründe, jeweils einer je Entscheidung:

- **Auf dem Rechner, nicht im Container.** Ein kompromittierter Container könnte seinen eigenen
  Filter sonst ändern. Konfiguration und Filter gehören root und liegen in `/etc/moneymanager/`.
- **Der Filter wirkt auf den Hostnamen des `CONNECT`.** Gemessen mit tinyproxy 1.11.2 aus
  Debian 13: `FilterType fnmatch` + `FilterDefaultDeny Yes` lässt `CONNECT bank:443` durch und
  beantwortet jeden anderen Namen, auch eine IP-Adresse, mit 403; andere Ports als 443 lehnt
  `ConnectPort` ab. fnmatch statt Regex: ein Name je Zeile, ganze Zeichenkette, nichts zu
  maskieren. Gross geschriebene Namen passen nicht (Node schreibt klein).
- **Die Liste ist die Capability der Desktop-App.** `scripts/vermittler-banken.mjs` erzeugt
  `haertung/vermittler-banken.txt` aus `src-tauri/capabilities/fints-banken.json` (eingehängt in
  `npm run bankenliste`); `src/servervorlage.test.ts` prüft Gleichheit. Zwei Listen wären zwei
  Wahrheiten: ein Host mehr wäre ein Weg ohne Freigabe, einer weniger ein Abruf, der nachts scheitert.
- **Die Sperre bekommt eine Ausnahme, keine Öffnung.** Im `input`-Hook: Brücke → `172.30.99.1`,
  `tcp dport 8888`, `ct state new accept`, vor dem drop. Im `forward`-Hook nichts: der Container
  erreicht kein Ziel jenseits des Rechners. Die Wächter in `servervorlage.test.ts` halten fest, dass
  Adresse und Port in Compose, Sperre, Konfiguration und Prüfskript dieselben sind und dass die
  Ausnahme nur diese eine ist.
- **DNS braucht der Container nicht.** Mit `HTTPS_PROXY` schickt Node den Namen im `CONNECT` mit und
  der Vermittler löst auf (gemessen: Node 26.14 baut den Tunnel zu einem Namen, den der Container
  selbst nicht auflösen kann). **Und er darf es auch nicht, deshalb `dns: ["127.0.0.1"]` in Compose.**
  Ohne die Zeile nimmt Dockers eingebetteter DNS (127.0.0.11) die Namensserver des Rechners. Einen
  IPv4-Server fragt er aus dem Netz des Containers an, das bleibt im `forward`-Hook hängen. Einen
  IPv6-Server fragt er aber aus dem Netz des RECHNERS an, wenn der Container kein IPv6 hat (Docker
  26.1.5, `libnetwork/internal/resolvconf`, `addr.Is6() && !ipv6`), und dort gilt die Sperre nicht.
  Gemessen auf dem Pi, dessen Tailscale einen IPv6-Namensserver einträgt: Nach 4 Sekunden (der erste
  Server läuft in die Sperre) war jeder Name aufgelöst, ein erfundener kam als „gibt es nicht“ zurück.
  Jede Anfrage nach einem Namen wäre damit ein Weg hinaus, an Vermittler und Sperre vorbei. Ein
  eigener `dns:`-Eintrag hebt die Ausnahme auf (`NSOverride`); 127.0.0.1 im Container führt nirgendwohin,
  eine Anfrage scheitert sofort, `localhost` steht in `/etc/hosts`. `moneymanager-vermittler-pruefen`
  prüft, dass sich `example.com` nicht auflösen lässt.
- **`NODE_USE_ENV_PROXY=1` ist Pflicht.** Ohne sie beachtet Node `HTTPS_PROXY` nicht (gemessen:
  `fetch` und `https.get` gehen dann direkt); mit ihr beide (Node-Dokumentation „Built-in proxy
  support“, `nodejs.org/api/http.html#built-in-proxy-support`). `NO_PROXY=localhost,127.0.0.1`,
  damit der Healthcheck nie über den Vermittler geht. Die Compose-Datei der Entwicklung hat beides
  nicht: dort gibt es weder Sperre noch Vermittler, und ein Bankabruf in der Entwicklung ist
  verboten (Wurzel-`CLAUDE.md`).
- **Er bindet an die Brücke, die Docker anlegt.** tinyproxy kennt kein `IP_FREEBIND`, und
  `net.ipv4.ip_nonlocal_bind` gälte für den ganzen Rechner. Stattdessen: das Drop-in setzt
  `After=docker.service` und `PartOf=docker.service` (Docker neu → der Vermittler bindet neu) und
  prüft vor dem Start, ob die Adresse da ist; fehlt sie, scheitert der Start und `Restart=on-failure`
  versucht es nach 5 Sekunden wieder, bis `docker compose up` die Brücke angelegt hat. Die Prüfung
  läuft mit `+` ausserhalb der Sandbox: `ip` braucht Netlink, das `RestrictAddressFamilies` dem
  Dienst verbietet, und ohne `+` scheiterte sie immer (auf dem Pi gemessen).
- **Gehärtet** (Drop-in aus `einrichten.sh`, jede Zeile dort begründet): eigener Benutzer, keine
  Capabilities, `ProtectSystem=strict`, `NoNewPrivileges`, nur IP und Unix-Sockets, Systemaufrufe
  gefiltert. Er schreibt nichts (Log ins Journal). Gemessen: `systemd-analyze security` 1.8 (OK);
  tinyproxy läuft unter `--user tinyproxy --cap-drop ALL --read-only` unverändert.
- **Was der Vermittler nicht kann:** er prüft den Namen, nicht den Inhalt. Über einen Bank-Host
  ginge auch Klartext-HTTP auf Port 80 der Bank (tinyproxy kennt keinen Schalter dagegen); er
  erreicht damit nur die Bank. Ein Weg zu einem anderen Ziel entsteht dadurch nicht.

Der Test `ausgang.test.ts` (3c) gilt weiter für den Quelltext des Servers; der Weg des Abrufs ist
der Vermittler, die Prüfung des Betriebs `sudo moneymanager-vermittler-pruefen`.

## Der Umzug eines Bestands (`moneymanager-umziehen`)

`server/haertung/moneymanager-umziehen` bringt die verschlüsselte `moneymanager.db` der
Desktop-App in den Server (Anleitung: `README.md`, Abschnitt 9). Die Regeln, jeweils mit Grund:

- **Erst der Probelauf auf einer KOPIE, dann das Ersetzen.** Ob Code und Datei zusammenpassen
  (Schlüssel, Format, Migrationen), weiss man erst, wenn ein Server sie geöffnet hat. Der
  Probelauf startet dafür das Image der laufenden compose.yaml mit derselben Härtung, ohne Netz,
  auf einem Wegwerf-Volume; bis dahin ist nichts verändert. Danach liegt eine Sicherung bereit
  (Volume als tar, bisheriger Schlüssel), und ein ungesunder Start holt sie zurück.
- **Eingesetzt wird die migrierte Kopie, nicht das Original.** Es ist genau die Datei, die ein
  Server nachweislich geöffnet hat; der Start im Betrieb fährt keine Migration mehr, die noch
  scheitern könnte. Das Original bleibt bis nach dem gesunden Start im Eingang.
- **Der Code kommt nur vom Terminal** (ohne Echo) und liegt nur in einer Datei unter einem
  eigenen `mktemp -d`, die jeder Ausgang per `trap` löscht — nie als Argument und nie aus der
  Umgebung, aus demselben Grund wie `MM_CODE` (Abschnitt „Regeln“).
- **Neu einrichten statt übertragen.** Passwort, Geräte, Passkeys, Produktnummer, PINs und
  Agenten liegen in Tabellen des Servers (`geraet`, `geraet_passkey`, `server_geheimnis`), die der
  Bestand der Desktop-App leer trägt: die App benutzt sie nie. Was der Pi bis dahin dort hatte,
  gehörte zum erfundenen Spielstand. Das ist gewollt: ein Vertrauensverhältnis (freigegebene
  Geräte, ein Passwort) soll nach einem Umzug frisch entstehen und nicht von einer Datei erben,
  die auf einem anderen Rechner lag. Das Werkzeug zeigt die Liste am Ende.
- **Die Pfade (`MM_ORT`, `MM_VOLUME`) sind nur für die Probe überschreibbar**
  (`scripts/umzug-probe.sh`). `sudo` setzt die Umgebung zurück; wer sie im Betrieb biegen könnte,
  hätte den Zweck des Werkzeugs (nur mit Passwort an Schlüssel und Bestand) umgangen.
- **Ein neues Volume behält kein `chown`, solange es leer ist:** Docker kopiert beim Einhängen
  in ein leeres Volume Besitzer und Rechte des Ordners aus dem Image. Das Werkzeug legt die
  Datei im selben Helferlauf an, in dem es den Besitzer setzt.
- **Die Sicherungen `vor-umzug-*` räumt `moneymanager-aktualisieren` nicht ab:** sie tragen den
  Stand VOR einem Umzug, und der soll nicht nach fünf Aktualisierungen verschwinden.

## Aufbau

| Datei | tut |
|---|---|
| `index.ts` | der Prozess: Umgebung lesen, starten, SIGTERM/SIGINT sauber beenden; mit dem Wort `geraete` stattdessen ein Befehl |
| `start.ts` | `konfigurationLesen`, `starten`: Datei öffnen, Naht setzen, Migrationen, Spielstand, lauschen |
| `datenbank.ts` | die Node-Umsetzung der Naht auf `better-sqlite3-multiple-ciphers` |
| `warteschlange.ts` | jeder Zugriff nacheinander |
| `lesespeicher.ts`, `lesezeit.ts` | der Lesespeicher der Naht; die Lesezeit je Aufruf für das Protokoll |
| `sicherung.ts` | der Sicherungs-Port auf Dateien (`VACUUM INTO`), die Namen, der Zeitgeber der Tagessicherung |
| `schluessel.ts` | Wiederherstellungscode lesen, `PRAGMA key`-Wert bilden |
| `anfragen.ts` | die Anfragen, zwei Handler: App-Lauscher (`/health`, `/api/` an `leitung.ts`, Oberfläche — kein `/mcp`) und MCP-Lauscher (`/mcp` an `mcp/eingang.ts`, `/health`, sonst 404) |
| `leitung.ts` | die Leitung: Anmelden und Aufrufe, die Prüfungen in ihrer Reihenfolge |
| `oberflaeche.ts` | liefert die gebaute Oberfläche aus (nur mit `MM_OBERFLAECHE`), samt CSP und Schutz gegen Pfad-Ausbruch |
| `geraete.ts` | Zugänge (Geräte und Agenten) anmelden bzw. anlegen, freigeben, prüfen, widerrufen, Rechte setzen (Tabelle `geraet`) |
| `befehle.ts` | die Kommandozeile `geraete liste \| freigeben [--verwalter] \| widerrufen \| agent-anlegen \| rechte \| passkey-zuruecksetzen` und `passwort-setzen` |
| `verwaltung.ts` | `POST /api/verwaltung/*`: Zugänge von einem Gerät mit dem Recht `verwalten` aus verwalten (Abschnitt „Server verwalten“) |
| `zeitplan.ts`, `zeitplanzustand.ts` | der tägliche Abruf (Abschnitt „Der tägliche Abruf“): Zeitgeber, Einstellung, Zustand je Zugang |
| `abruf.ts`, `abrufauftraege.ts`, `abrufadapter.ts` | `POST /api/abruf/*` (Abschnitt „Der Abruf auf dem Server“), die Aufträge im Speicher, der Adapter des Servers samt Endpunkt-Prüfung und Probebank-Wahl |
| `tor.ts` | wer an Leitung und Verwaltung darf und wie: Token im Kopf (Desktop-App) oder Geräte-Cookie plus Passkey-Sitzung im Kopf `x-mm-sitzung` (Fenster), `eingang` (Abschnitt „Das Fenster“, App-Sperre) |
| `passkey.ts`, `passkeyEndpunkte.ts`, `sitzung.ts` | WebAuthn mit `@simplewebauthn/server` (`MM_URSPRUNG`, Herausforderungen, Passkeys in `geraet_passkey`), `POST /api/passkey/*`, die Sitzung im Speicher (Server und Fenster) |
| `softwareAuthenticator.ts` | NUR für Tests: echte WebAuthn-Antworten mit WebCrypto; nicht im Bündel |
| `passwort.ts`, `sperre.ts`, `geheimnisse.ts`, `terminal.ts` | das Server-Passwort (scrypt), die Sperre nach Fehlversuchen, die Tabelle `server_geheimnis`, die Eingabe ohne Echo |
| `mcp/` | der Eingang `/mcp` für Agenten: Rechte, Werkzeuge, Protokoll (Abschnitt „Der Eingang für Agenten“) |
| `bauen.mjs` | bündelt den Server zu EINER Datei (`dist/server.mjs`) |
| `vorlagen.ts`, `vorlagenErzeugen.ts`, `vorlagen/` | die festen Verschlüsselungs-Vorlagen, siehe unten |
| `haertung/` | Härtung des Server-Rechners: `einrichten.sh`, die Sperre nach aussen (`sperre.nft`), der Vermittler (`vermittler.conf`, `vermittler-banken.txt`, `moneymanager-vermittler-pruefen`), `moneymanager-aktualisieren`, `moneymanager-geraete`, `moneymanager-passwort` und `moneymanager-umziehen` (alle nur mit sudo); Anleitung in `README.md`, Abschnitt 8 |

Getestet wird mit `npm --prefix server test` (eigene Vitest-Konfiguration, echtes SQLCipher,
keine Attrappe) und `npm --prefix server run typecheck`. Das **Bündel** braucht zusätzlich das
`node_modules` der Wurzel — es bündelt `src/` mit —, die **Tests** nicht mehr als das der
Wurzel für die Werkzeuge (`vitest`, `tsc` liegen dort).

## Regeln, jeweils mit Grund

**Der Schlüssel kommt aus einer DATEI, nie aus einer Variable mit dem Wert.**
`MM_SCHLUESSELDATEI` nennt den Pfad (ein Docker-Secret liegt unter `/run/secrets/`).
Eine Umgebungsvariable stünde in `docker inspect`, in `/proc/<pid>/environ` und in jedem
Absturzbericht, der die Umgebung mitschreibt. Wer `MM_CODE` setzt, bekommt einen Abbruch statt
einer stillen Missachtung — er glaubt sonst, der Wert werde benutzt, und hat ihn schon
in die Umgebung gelegt. **Der Wert steht in keinem Log und in keiner Fehlermeldung**; die
Tests lesen das Protokoll und die Meldungen nach. Im Speicher gilt, was sich in JavaScript
erreichen lässt: die Bytes werden nach dem Öffnen überschrieben, der Hex-Text für das Pragma
nicht (Zeichenketten lassen sich nicht überschreiben).

**Rohschlüssel, nicht Passphrase-Ableitung.** Der Wert ist `"x'…'"` mit 64 Hexzeichen, wie
`Datenschluessel::als_pragma` in Rust. SQLCipher leitet dann nichts ab; hinge es an der
eigenen Ableitung, passte der Wiederherstellungscode der App nicht mehr zu dem, was die
Datei verschlüsselt.

**Eine Verbindung, und die Warteschlange ist Pflicht.** SQLite hat einen Schreiber, und
eine Transaktion ist dort ein Zustand der Verbindung, kein Aufruf: zwischen `BEGIN` und
`COMMIT` gehört alles, was auf ihr läuft, zu ihr. Sobald sie über mehrere `await`s geht
(`migrate` tut es), kann Node dazwischen eine fremde Anfrage bedienen — ihr `ROLLBACK` risse
die Zeile der anderen mit. In Rust gab es das nie, weil jede Transaktion ihre eigene
Verbindung aus dem Pool hält; hier ersetzt die Reihenfolge, was dort die Verbindungen
leisten. `schemasitzung` hält die Warteschlange für die Dauer ihrer ganzen Arbeit,
`transaktion` ist ein einziger Block. `datenbank.test.ts` startet zwei Sitzungen gleichzeitig
und zeigt, dass sich nichts vermischt — **und dass es ohne Warteschlange tatsächlich
passiert**; ein Test, der auch ohne sie grün wäre, bewiese nichts.

**Der Lesespeicher: dieselbe Abfrage liest nur einmal, bis geschrieben wird**
(`lesespeicher.ts`). Ein lesender Aufruf verbringt den grösseren Teil seiner Zeit mit Lesen,
auf einem Pi 4 ohne Krypto-Erweiterung entschlüsselt SQLCipher dabei in Software, und
dieselben Tabellen werden mehrfach gelesen — in mehreren Schritten eines Use-Cases und von
jedem Bildschirm wieder. Drei Regeln halten ihn richtig:

- **Jeder Schreibweg dieser Verbindung leert ihn**: `execute`, `transaktion`, `schemasitzung`,
  `exklusiv` und ein `select`, das SQLite nicht „nur lesend“ nennt (`INSERT … RETURNING`),
  auch wenn der Schreibvorgang scheitert. Gespeichert wird nur `SELECT` und `WITH`.
- **Was eine andere Verbindung schreibt, zeigt `PRAGMA data_version`**: es ändert sich, sobald
  eine andere Verbindung festschreibt (die Kommandozeile `geraete` öffnet eine eigene). Vor
  jedem Lesen verglichen; ein Test schreibt über eine zweite Verbindung und wird rot, wenn der
  Vergleich fehlt.
- **Heraus gehen Kopien**, keine gespeicherten Zeilen: ein Use-Case darf seine Zeilen ändern,
  und ohne Kopie änderte er die Antwort für den nächsten. Das Kopieren kostet bei grossen
  Tabellen spürbar, weniger als das Lesen. Eingefrorene Zeilen wären billiger, aber ein
  Repository, das doch eine Zeile ändert, fiele dann erst auf dem Server auf und in keinem Test.

Er hält höchstens `LESESPEICHER_GRENZE` Abfragen und lässt die am längsten unbenutzte fallen.
Die Desktop-App hat ihre eigene Naht in Rust und keinen Lesespeicher.

**Dieselben Werte wie über Tauri.** Platzhalter `$n` (auch mehrfach), Bool → 0/1,
`undefined` → NULL, ein BLOB kommt als Zahlenliste zurück, und Ganzzahlen bleiben
Ganzzahlen: better-sqlite3 bindet eine JS-Zahl nur dann als INTEGER, wenn sie in 32 Bit passt,
sonst als Fliesskomma. Ein Cent-Betrag jenseits von 21 Millionen Euro ginge so als REAL in
die Datenbank — deshalb gehen grössere ganze Zahlen als `BigInt`. Das ist keine Feinheit,
sondern Geld.

**Das native Modul wird nie übersetzt.** `better-sqlite3-multiple-ciphers` bringt eine
`binding.gyp` mit; ohne Vorkehrung ruft npm ≤ 11 dann ungefragt `node-gyp rebuild` auf. Es
steht deshalb in `server/package.json` unter `allowScripts` auf `false` (**verweigert**, und
das Skript `scripts/install-skripte-pruefen.mjs server` prüft in der CI, dass jedes
Install-Skript so oder so entschieden ist), im Image zusätzlich `--ignore-scripts`. Was
läuft, sind die vorgebauten Dateien im Paket (`prebuilds/`); das Image behält nur
`linux-arm64`. Die Version ist **exakt gepinnt** (kein `^`), weil mit dem Modul die
SQLite- und die Chiffre-Fassung mitwandern — ein Update soll eine Entscheidung sein,
die die Vorlagen unten prüfen.

**Die Chiffre-Bibliotheken müssen dieselbe Datei lesen.** Die App schreibt mit SQLCipher
(sqlx), der Server mit SQLite3 Multiple Ciphers (Chiffre `sqlcipher`, `legacy=4`). Beide
„sollen" SQLCipher 4 sprechen — eine Zusage der Bibliotheken, die bei einem Update brechen
kann, ohne dass eine Seite allein es merkt. `server/vorlagen/` trägt deshalb zwei feste
Dateien mit erfundenem Inhalt und einem offensichtlichen Testschlüssel (die Bytes 0x00 bis
0x1f), je von einer Seite geschrieben; `server/vorlagen.test.ts` und `src-tauri/src/vorlagen.rs`
lesen BEIDE. Die Endung ist `.sqlcipher`, weil `.db` von `.gitignore` und Muster-Guard
abgewiesen wird — mit Grund, und eine Ausnahme dafür hiesse, den Schutz für alle übrigen
aufzuweichen. Neu erzeugen, nur auf Anweisung, im Wurzelverzeichnis:

```bash
cargo test --manifest-path src-tauri/Cargo.toml --lib vorlagen::erzeugen -- --ignored
npx vite-node server/vorlagenErzeugen.ts
```

Beide Dateien ändern sich dabei (SQLCipher schreibt ein neues Salz), der Inhalt nicht. Ein
roter Vorlagentest nach einem Update heisst: eine der Bibliotheken hat ihre Voreinstellung
geändert. **Nicht die Vorlage neu erzeugen, bis man weiss welche** — sonst prüft jede Seite
wieder nur ihre eigene Datei.

**Der Server hat genau einen Weg nach draussen: den Bankabruf.** `ausgang.test.ts` (auch für `server/mcp/`) hält fest: kein `fetch`, kein
`node:https`/`net`/`tls`/`dgram`/`dns`/`child_process`, von `node:http` nur der Server. Der Server-Code selbst
lauscht und spricht nicht. Der Weg hinaus ist die Bibliothek `lib-fints`, und nur sie: erreicht
allein über `src/adapters/fints/fintsAdapter.ts`, gebaut in genau einer Datei (`abrufadapter.ts`), mit einem Endpunkt, der
in der DK-Bankenliste steht. Der Test formuliert das (keine Server-Datei zieht `lib-fints`, nur `abrufadapter.ts` zieht
`fintsAdapter`, weder `fints/index` noch `fints/transport`, keine Produktnummer aus der Umgebung).

**`src/` kennt `server/` nicht, und `server/` zieht aus `src/` nur, was dort steht:**
Persistenz, Fassaden (`application/index`, `application/ports`, `core/index`),
`adapters/dienste`, den FinTS-Adapter samt Bankenliste und Probebank (`adapters/fints/fintsAdapter|bankenliste|probebank` — nicht
`index` und nicht `transport`, siehe „Der Abruf auf dem Server“), die Sicherung (`application/sicherung`: Use-Case und Port), die Leitung (`adapters/leitung/`: Kodierung, Version, Liste der
Aufrufe, Client, Weiche — die Dateien, die Client und Server teilen), `version` und den Spielstand. Keine Oberfläche, keine Interna einzelner
Bereiche. `src/architektur.test.ts` („Der Server") prüft beides; der Test löst die Importe
selbst auf, weil der Schichtenprüfer alles ausserhalb von `src/` übergeht und einen Import
von `server/` nie sähe.

**Bündeln ohne `.env` und ohne `public/`.** Vite setzt jede `VITE_…`-Variable aus einer
`.env`, die es findet, dort ein, wo sie im Quelltext vorkommt — auch die FinTS-Produktnummer.
`bauen.mjs` schaltet das Laden ab (`envDir: false`); der Server braucht keine, und eine
Datei, die auf dem Bau-Rechner zufällig daliegt, gehört nicht ins Bündel.

## Das Image

`Dockerfile.server`, mehrstufig, aus dem Wurzelverzeichnis zu bauen:

```bash
docker build --platform linux/arm64 -f Dockerfile.server -t moneymanager-server .
docker run --rm --read-only --init -p 127.0.0.1:3000:3000 \
  -v moneymanager-daten:/daten \
  -v "$PWD/schluessel.txt:/run/secrets/mm_schluessel:ro" \
  moneymanager-server
```

- **Nicht als root** (`USER node`), und **`--read-only` geht**: geschrieben wird nur in
  `/daten` (ein Volume). `-wal` und `-shm` entstehen dort neben der Datenbank. Gemessen: Start
  mit Migrationen und Spielstand läuft ohne beschreibbares `/tmp`; legt SQLite bei einer
  grossen Abfrage doch eine temporäre Datei an, braucht der Container `--tmpfs /tmp`. Die Dateien entstehen mit
  `umask 0077`, wie in der App.
- **Der Port gehört auf `127.0.0.1` des Hosts.** Das Image lauscht an `0.0.0.0`, weil
  es im Container nicht anders erreichbar wäre; wer ihn nach aussen veröffentlicht, hat
  den Server im Netz stehen. Tailscale läuft davor, nicht der Port nach draussen.
- **Die Oberfläche steckt im Image** (`/app/oberflaeche`, `MM_OBERFLAECHE` gesetzt): der Bau-Schritt
  baut sie mit dem Fenster-Bau, ohne `.env`. Aus `src-tauri` öffnet der Kontext genau zwei
  Symbole.
- **Der Kontext ist eine Positivliste.** `.dockerignore` schliesst alles aus und öffnet nur,
  was der Bau braucht; `.env` (trägt die FinTS-Produktnummer der DK) und `.privacy-terms`
  stehen zusätzlich ausdrücklich darin, **hinter** allen Öffnungen, weil die letzte passende Zeile
  gilt. `src/serverimage.test.ts` hält das fest — die beiden Dateien sind gitignoriert und
  fehlen deshalb in der CI, der Fehler zeigte sich nur auf der Maschine, auf der sie liegen.
  Der Server bringt die Produktnummer nicht mit; der Betreiber trägt sie ein (oben).
- **Die Basis hängt an einem Digest**, nicht an einem Tag; Auffrischen steht im Kopf des
  Dockerfiles. Dependabot sieht sie nicht, das ist eine Wiedervorlage beim Heben von Node.
- **`HEALTHCHECK`** fragt `/health` vom Container aus gegen sich selbst. 503 (Schema hinter
  dem Stand dieses Codes, Datenbank unerreichbar) gilt als nicht gesund.
- **Nur linux/arm64 ist geprüft** (der Pi). Ein Bau für `amd64` bräuchte `linux-x64.node`
  im Prebuilds-Filter des Dockerfiles; ohne Anpassung scheitert er mit Absicht (`test -f`).

## Umgebung

| Variable | Bedeutung | Voreinstellung |
|---|---|---|
| `MM_SCHLUESSELDATEI` | Pfad der Datei mit dem Wiederherstellungscode | **Pflicht** (im Image `/run/secrets/mm_schluessel`) |
| `MM_DATEI` | Datenbankdatei | `./daten/moneymanager-server.db` (im Image `/daten/…`) |
| `MM_SPIELSTAND=1` | erfundenen Spielstand einspielen; **nur in eine neue Datei**, sonst Abbruch | aus |
| `MM_PORT`, `MM_HOST` | wo er lauscht | `3000`, `127.0.0.1` (im Image `0.0.0.0`) |
| `MM_MCP_PORT`, `MM_MCP_HOST` | der zweite Lauscher NUR für `/mcp`; ohne den Port gibt es ihn nicht (MCP aus); gleicher Port wie `MM_PORT` bricht den Start ab | aus, `127.0.0.1` (im Image Host `0.0.0.0`, der Port **nicht** gesetzt) |
| `MM_OBERFLAECHE` | Verzeichnis mit der gebauten Oberfläche (das Fenster); ohne sie liefert der Server keine Dateien aus | leer (im Image `/app/oberflaeche`) |
| `MM_URSPRUNG` | die Adresse, unter der die Oberfläche erreichbar ist, für Passkeys: `https://<name>.<tailnet>.ts.net[:8443]` oder lokal `http://localhost:<port>`; ohne sie bleibt das Fenster gesperrt (Desktop-App und Agenten nicht) | leer |
| `MM_PROBEBANK_NACHTS=frei` | nur mit Probebank: sie fragt dem täglichen Abruf nichts, sein Lauf geht ohne Freigabe durch (sonst endet er mit „Freigabe nötig“) | aus |
| `MM_PROBEBANK=1` | die Probebank statt echter Banken; **nur auf einem Bestand mit Spielstand-Merker**, sonst bricht der Start ab; nie in `compose.beispiel.yaml` | aus |
| `MM_BANKENLISTE` | die DK-Bankenliste (JSON); ohne Angabe `<MM_OBERFLAECHE>/bankenliste.json` (das Image legt sie dorthin, `Dockerfile.server`); ohne Liste ruft der Server bei keiner Bank ab | — |
| `MM_MESSEN=alle` | jede Anfrage mit Methode, Pfad, Status und Dauer ins Protokoll, jeden Aufruf mit Zeit und Grösse (nie Werte); zum Suchen, wo ein Gerät wartet, mit `docker compose logs -t` | aus |
| `MM_HERKUNFT` | weitere Herkünfte für CORS, durch Komma getrennt; nur zum Entwickeln (`http://localhost:1420`) | leer |

Die Befehle `geraete …` lesen dieselben Variablen (`MM_SCHLUESSELDATEI`, `MM_DATEI`); im Image
stehen sie schon, `docker exec` erbt sie.

## Der Client der Desktop-App (Stufe 2b-1)

Die App arbeitet auf Wunsch mit dem Bestand auf dem Server statt mit ihrem eigenen:
Einstellungen → Karte „Server“. Wie das gebaut ist, jeweils mit Grund:

- **Eine Tür, `src/adapters/dienstzugang.ts`.** Die Oberfläche ruft Use-Cases nur noch von
  dort (`architektur.test.ts` hält fest, dass sie `dienste.ts` nicht mehr direkt benutzt;
  `dienstzugang.test.ts`, dass die Tür jeden Export führt). Je Aufruf entscheidet die
  Weiche (`leitung/weiche.ts`): lokal, über die Leitung oder gar nicht. Rund fünfzig
  Stellen, die den Betrieb je selbst abfragten, wären fünfzig, die ihn vergessen können —
  und ein vergessener Aufruf läse still den falschen Bestand. Der Server importiert
  `dienste.ts` weiter direkt.
- **Nie still auf lokal zurück.** Zwei Bestände, die abwechselnd antworten, sind zwei
  Wahrheiten. Jeder Fehler der Leitung ist ein eigener Fehler (`LeitungFehler`: `netz`,
  `nichtAngemeldet`, `appZuAlt`, `serverZuAlt`, `server`, …); die Oberfläche zeigt dann
  „Server nicht erreichbar“ mit „Erneut versuchen“ und „Mit dem Bestand auf diesem Rechner
  arbeiten“, und die Umschaltung macht der Nutzer.
- **Was die ausgeschlossenen Aufrufe im Server-Betrieb tun** (`leitung/serverbetrieb.ts`,
  je Eintrag mit Test): *lokal* läuft, was der App selbst gehört (Passphrase und Sperre,
  Zeitsperre, Updater); *nicht da* ist, was Daten des Haushalts betrifft und lokal den
  falschen Bestand läse oder schriebe (die lokalen Exportaufrufe, Aufrufe mit einem Adapter als Argument) — die Oberfläche
  blendet den lokalen Weg aus; der Export des Servers geht über die Verwaltung (Abschnitt „Exporte über die Verwaltung“); *Auftrag* ist, was eine Funktion als Argument nimmt, dessen Wirkung aber dem Server gehört
  (`bankAbrufen`, `bankzugangPruefen`, seit 3c): die Weiche führt es über den Auftragsclient. Die
  Bankzugänge und Kontozuordnungen sind seit 3b dort.
- **Adresse, Token und Schalter liegen im lokalen, verschlüsselten Bestand** (`einstellung`,
  Schlüssel `server.*`, `application/serveranschluss.ts`), nicht im Browser-Speicher. Kein
  Export liest die Tabelle; das Token steht in keinem Protokoll und in keiner
  Fehlermeldung.
- **Nur zwei Arten von Adressen:** `https://<name>.ts.net` und `http://127.0.0.1`/
  `http://localhost`; alles andere lehnt schon die Eingabe ab, und die CSP der App sperrt es
  (`src-tauri/CLAUDE.md`).
- **Freigabe nur auf Verlangen.** Die Karte zeigt den Code und den Befehl für den Server und
  fragt erst auf „Freigabe prüfen“ nach; es gibt keine Nachfrage im Hintergrund. Der Server
  meldet Wartende und Freigegebene gleich (401), und die App fragt mit einem Aufruf, der nichts
  verändert (`letztesKonto`): geht er durch, ist das Gerät freigegeben.
- **Ein Wechsel lädt die Oberfläche neu.** Der Betrieb gilt je Sitzung; ein Wechsel mitten
  drin liesse Ergebnisse aus zwei Beständen in einem Screen zusammenkommen.
- **`kategorisierung` ging von 2b-1 bis Leitung 7 über die Leitung** (Stufe 2a hatte es
  ausgeschlossen, weil es „Funktionen“ liefere): es lieferte Karten, Regeln und das Modell,
  also Daten, und die Review-Inbox rechnete damit die Begründung eines Vorschlags. Seit
  Leitung 7 rechnet sie der Server (`inbox`), und `kategorisierung` ist kein Aufruf mehr.

## Das Fenster (Stufe 2b-2)

Der Server liefert die Oberfläche selbst aus; ein Handy öffnet `https://<name>.ts.net/` im
Browser und arbeitet mit dem Bestand auf dem Server. Alles Fachliche geht über dieselbe
Leitung wie bei der Desktop-App, an den eigenen Ursprung (`location.origin`).

**Die Oberfläche läuft in drei Formen, und die Form wird gewählt, nicht erraten**
(`src/adapters/leitung/form.ts`): *Tauri* (Desktop-App), *Vorschau* (`npm run vorschau`:
Browser, Attrappe, Spielstand) und *Fenster*. „Kein Tauri“ heisst nicht „Fenster“ — die
Vorschau läuft auch ohne Tauri, und mit einem Server hat sie nichts zu tun. Das Fenster
kommt allein aus einem eigenen Bau im Modus `fenster` (`vite.fenster.config.ts`,
`npm run fenster:bauen` nach `dist-fenster/`).

**Dieser Bau trägt nie die Produktnummer der DK.** `envDir: false` lädt keine `.env`, und
`envPrefix` ist ein Präfix, das keine Variable trägt: Vite setzt sonst auch `VITE_…` aus der
Umgebung des Prozesses ein. `src/fenster.test.ts` baut wirklich, mit gesetzter Variable,
und sucht nach ihr. Das Image baut ohne `.env` im Kontext (`.dockerignore`).

**Anmeldung per Cookie, nicht per `localStorage`.** `POST /api/anmelden` mit
`{"geraetename": …, "cookie": true}` setzt das Token als Cookie
`mm_geraet` (`HttpOnly; Secure; SameSite=Strict; Path=/api`, ein Jahr); der Körper trägt nur
den Freigabecode. Kein Skript der Seite sieht das Token, auch kein eingeschlepptes. Die
Desktop-App schickt das Feld nicht und bekommt das Token im Körper wie bisher. Aufrufe
akzeptieren `Authorization: Bearer` oder das Cookie (der Kopf gilt, wenn beides da ist),
beides gegen denselben Hash in `geraet`.

- **CSRF** fängt nicht das Cookie ab, sondern die Form der Aufrufe: `x-mm-leitung` und
  `content-type: application/json` sind Pflicht. Ein Formular einer fremden Seite kann beides
  nicht setzen, ein Skript von dort löst eine Vorabfrage aus, die der Server fremden Herkünften
  nicht freigibt; dazu `SameSite=Strict`. `server/fenster.test.ts` hält fest: Cookie ohne
  den Kopf wird abgewiesen (426), falscher Inhaltstyp (415), GET (405), und eine fremde
  Herkunft bekommt keinen einzigen `access-control-*`-Kopf.
- **`POST /api/abmelden` löscht nur das Cookie.** Das Gerät bleibt am Server freigegeben;
  widerrufen kann es der Betreiber (`geraete widerrufen`) oder ein Verwaltungsgerät
  (`/api/verwaltung/widerrufen`). Ein Aufruf, den jedes Gerät machen dürfte und der
  Freigaben zurücknähme, wäre ein Weg, jedes Gerät hinauszuwerfen.
- **`Secure` und lokal:** Chrome und Firefox akzeptieren das Cookie auch über
  `http://127.0.0.1`; für Safari ist das nicht geprüft. Im Tailnet gilt `https://….ts.net`
  (`tailscale serve`), und dort ist es kein Thema.

**Startbild ohne Freigabe:** „Dieses Gerät anmelden“ — Name (aus dem User-Agent grob
vorbelegt), „Anmelden“, danach der Code gross, darunter der Befehl
(`docker exec <container> node server.mjs geraete freigeben <code>`) zum Kopieren und
„Freigabe prüfen“. Kein automatisches Nachfragen. Der Code geht beim Neuladen verloren (der
Server nennt ihn nur einmal); dann meldet man sich neu an, das alte wartende Gerät verfällt
nach einer Stunde.

**Kein Passphrase-Bildschirm im Fenster.** Der Server ist mit seiner Schlüsseldatei offen,
und das Gerät weist sich per Cookie aus — **und seit Migration 95 zusätzlich mit einem
Passkey** (nächster Absatz). Bis dahin stand hier: „Wer das Handy entsperrt in der Hand hat,
hat den Bestand“; das gilt nicht mehr. Bei Verlust schützt jetzt Face ID bzw. der Gerätecode,
und danach der Betreiber: er widerruft das Gerät am Server, und das Cookie öffnet nichts mehr.

**Die App-Sperre: ohne Passkey kein Zugriff (seit Migration 95).** Das Geräte-Cookie
(`mm_geraet`, ein Jahr) sagt, WELCHES Gerät ruft; es reichte bis dahin für alles, und ein
entsperrtes, gestohlenes Handy hatte damit den ganzen Bestand. Jetzt braucht ein Fenster
**zusätzlich eine Sitzung**, die ein Passkey eröffnet hat (WebAuthn: Face ID, Touch ID oder
Gerätecode). Ohne sie antworten Leitung, Verwaltung und alles unter `/api/` mit
`401 {"fehler":"appGesperrt","passkey":"fehlt"|"vorhanden"|"nichtKonfiguriert"}`; die
Oberfläche erkennt das und zeigt den Sperrbildschirm („Entsperren“, beim ersten Mal „Face ID
für dieses Gerät einrichten“). Die Gründe stehen jeweils dabei:

- **Auf dem Server, nicht im Browser.** Eine Sperre, die nur die Oberfläche zeichnet, liesse
  sich mit dem Cookie und `curl` umgehen. Das Tor (`tor.ts`) steht VOR der Leitung und der
  Verwaltung — beide fragen dieselbe Funktion (`geraetAusweisen`), es gibt keinen dritten Weg
  zu einem Gerät. `/api/anmelden`, `/api/abmelden`, `/api/passkey/*` und `/health` stehen
  davor, weil sie das Tor erst öffnen (Anmelden und Freigabe laufen, wie sie liefen).
- **Die Desktop-App ist ausgenommen, mit Grund.** Passkeys gehen in WKWebView (Tauri auf
  macOS und iOS) nur mit Associated Domains bzw. einem Apple-Entitlement, und dafür gibt es
  kein Apple-Zertifikat. Ihr Schutz ist die **Passphrase**, und geprüft (Code gelesen,
  nichts geändert): im Server-Betrieb liegt das Token im lokalen, verschlüsselten Bestand
  (`einstellung`, `application/serveranschluss.ts`). `App.tsx` rendert nichts und lädt keinen
  Betrieb, solange `zugangsstand` nicht „offen“ sagt; erst danach `betriebLaden()` — und der
  Rust-Pool (`datenbank.rs`) antwortet bis zum Entsperren mit „Die Datenbank ist gesperrt“.
  Die App kommt also erst nach der Passphrase an ihr Token. Eine Kante bleibt: sperrt die App
  sich nach der Zeitsperre erneut, bleibt das Token im Arbeitsspeicher des Webviews, bis er
  neu lädt; die Oberfläche ist dann zu und es geht kein Aufruf hinaus.
- **Token im Kopf = Desktop-App, Cookie = Fenster — und der Server prüft, ob das stimmt**
  (`geraet.eingang`, `app` oder `fenster`). Ein Fenster darf nicht einfach sein Token in
  einen `Authorization`-Kopf setzen und die Sitzung auslassen. Drei Sperren: (1) das Token
  eines Fenster-Geräts erreicht nie ein Skript, es steht nur im `HttpOnly`-Cookie, und die
  Antwort der Anmeldung trägt es im Cookie-Fall nicht; (2) ein als `fenster` angemeldetes
  Gerät wird mit dem Token im Kopf **abgewiesen**, mit derselben Antwort wie ein unbekanntes
  Token (auch ein abgegriffenes Token, etwa aus dem Protokoll eines Zwischenhändlers, öffnet
  nichts); (3) ein Gerät aus der Zeit vor Migration 95 (`eingang` leer) wird beim ersten
  Cookie-Aufruf zum Fenster hochgestuft — wer ein Cookie schickt, ist ein Browser. Ein `app`-
  Gerät mit Cookie wird abgewiesen: jede Art hat genau einen Weg. Getestet in
  `passkey.test.ts` („Der Umgehungsversuch“).
- **Bestehende Fenster richten beim nächsten Öffnen einen Passkey ein**, bevor sie Daten
  bekommen. Die Einrichtung verlangt das gültige Geräte-Cookie; wer schon einen Passkey hat,
  braucht für einen weiteren die Sitzung (ein gestohlenes, gesperrtes Handy legt sich keinen
  eigenen dazu). Höchstens fünf Passkeys je Gerät.
- **Der eigene Name kommt aus der Konfiguration, nie aus dem `Host`-Kopf.** `MM_URSPRUNG` ist
  die Herkunft, unter der die Oberfläche erreichbar ist; daraus folgen die erwartete Herkunft
  und die RP-ID (der Rechnername ohne Port). Ein `Host`-Kopf stammt vom Aufrufer; läse der
  Server ihn, könnte jemand eine Zeremonie für seine eigene Domain führen lassen. Im Betrieb
  hinter `tailscale serve` auf Port 8443: `MM_URSPRUNG=https://<name>.<tailnet>.ts.net:8443`
  (der Port gehört zur Herkunft, nicht zur RP-ID); auf 443 ohne Port. Lokal:
  `http://localhost:<port>` (nicht `127.0.0.1`: eine IP-Adresse ist keine gültige RP-ID, der
  Browser lehnt sie ab; und nur `localhost` ist ohne `https` ein sicherer Kontext). Ohne
  `MM_URSPRUNG` bleibt das Fenster gesperrt (`nichtKonfiguriert`) und der Start warnt laut —
  **kein stiller Rückfall auf „ohne Sperre“**. Der Wert wird beim Start geprüft (kein Pfad,
  keine IP, `http` nur für `localhost`) und bricht sonst ab.
- **User Verification ist verlangt** (`required`, bei Einrichten und Bestätigen): sonst
  genügte die blosse Anwesenheit, ein Tippen. `authenticatorAttachment: platform`: der Passkey
  dieses Geräts, kein USB-Schlüssel, kein QR-Code zum Telefon.
- **Herausforderungen** sind einmalig (beim Prüfen entnommen, gelingt es oder nicht), zwei
  Minuten gültig, je Gerät und Zweck eine, im Speicher. Fehlversuche beim Bestätigen bremst
  die `Sperre` (fünf in 15 Minuten, dann 15 Minuten zu — auch für den richtigen Versuch).
- **Die Sitzung** (`sitzung.ts`): ein zufälliges Token, im Server nur als SHA-256 und nur im
  Speicher. **Jeder Start der App fragt nach dem Passkey** (Entscheidung des Eigentümers, am
  echten iPhone nötig geworden: mit der Sitzung im Cookie `mm_sitzung` öffnete ein beendeter
  und neu gestarteter Browser ohne Face ID). Deshalb lebt sie **nur im Arbeitsspeicher der
  laufenden Seite**: der Server gibt das Token einmal im Körper der Antwort von
  `einrichten-ende`/`entsperren-ende` heraus (`{"zustand":"entsperrt","sitzung":"…"}`) und setzt
  **kein** Cookie; das Fenster hält es in einer Variable (`src/adapters/leitung/sitzungsspeicher.ts`,
  nie in `localStorage`, `sessionStorage`, IndexedDB oder einem Cookie) und schickt es in
  `x-mm-sitzung` mit — `senden` im Client tut das für jede Anfrage des Fensters (Aufrufe,
  Verwaltung, Passkey, Abmelden). Neuladen, Kaltstart und Beenden verlieren es; dann ist der
  Passkey wieder nötig. **Das Geräte-Cookie bleibt, wie es war** (`HttpOnly`, ein Jahr): ein
  Fenster-Gerät braucht weiter BEIDES, und die Sitzung gilt nur für das Gerät, mit dem sie
  eröffnet wurde. Ein mitgeschicktes `mm_sitzung`-Cookie zählt **nicht** als Sitzung (nur der
  Kopf zählt); der Server setzt es beim nächsten Kontakt unter `/api/` abgelaufen (`Path=/`,
  wie es gesetzt wurde), damit nichts liegen bleibt. Der Preis gegenüber dem `HttpOnly`-Cookie:
  ein Skript der Seite könnte das Token lesen. Es gilt aber höchstens 15 Minuten ohne Anfrage
  und nur zusammen mit dem Geräte-Cookie, das kein Skript sieht — und ein Cookie, das das
  Beenden überlebt, wäre genau der Fehler, den es zu beheben gilt. **15 Minuten ohne Anfrage**
  (gleitend) und **höchstens 12 Stunden**, beides Konstanten ohne Umgebungsvariable (eine
  Sicherheitsgrenze, die man aufdrehen kann, wird aufgedreht). Ein Neustart des Servers beendet
  alle Sitzungen, gewollt. Das Tor fragt bei jeder Anfrage auch, ob das
  Gerät noch einen Passkey hat: setzt jemand sie am Server zurück (ein anderer Prozess,
  der die Sitzungen im Speicher nicht kennt), gilt die laufende Sitzung sofort nicht mehr.
- **Zurücksetzen**, wenn der Passkey weg ist (neues Handy, gelöschter Schlüsselbund):
  `node server.mjs geraete passkey-zuruecksetzen <kennung>` oder in der Verwaltung „Passkey
  zurücksetzen“ (verlangt das Server-Passwort). Das Gerät richtet beim nächsten Öffnen einen
  neuen ein — **nur mit seinem Cookie**. Deshalb nur für ein Gerät, das du in der Hand hast;
  ist es verloren oder gestohlen, nimmst du „Widerrufen“. Neu freigeben (neues Gerät mit
  eigenem Code) bleibt daneben möglich. Die Liste zeigt je Fenster „Passkey eingerichtet“
  oder „fehlt“.
- **Abmelden und „Jetzt sperren“** beenden die Sitzung sofort, am Server und im Speicher des
  Fensters (auch wenn der Server nicht antwortet: wer sperrt, will das Token nicht mehr
  halten); kehrt die App nach mehr als drei Minuten aus dem Hintergrund zurück
  (`visibilitychange`) oder antwortet der Server `appGesperrt`, wird das Token verworfen, sie
  zeigt wieder den Sperrbildschirm und die Screens (und damit ihre Daten im Speicher) sind weg.
- **Im Protokoll** stehen Gerätename und Ergebnis, nie Token, Sitzung, Credential-ID oder
  Herausforderung (auch die Meldungen der Bibliothek nicht: sie nennen manchmal die
  Herausforderung). `passkey.test.ts` liest das Protokoll nach.
- **Die Bibliothek:** `@simplewebauthn/server` 14.1.0, exakt gepinnt, ohne Install-Skript
  (`audit`, `audit signatures` und `scripts/install-skripte-pruefen.mjs server` grün), vom
  Bündel mitgebaut. Die Tests erzeugen echte Antworten mit WebCrypto
  (`softwareAuthenticator.ts`: P-256, Authenticator-Daten mit UP und UV, DER-Signatur) und
  zeigen für jeden Fehler (Herkunft, RP-ID, fehlendes UV, fremde Credential, Wiederholung),
  dass die Prüfung ihn findet.
- **Nicht geprüft:** ein echtes iPhone mit Face ID. Die Zeremonie ist gegen die Bibliothek
  des Servers und einen Software-Authenticator bewiesen, nicht gegen Safari.


**Was es im Fenster nicht gibt:** was nur die Desktop-App hat (der Export kommt über die Verwaltung und wird dort als Download angeboten): Updater,
Passphrase und Zeitsperre (in `LOKAL_IM_SERVERBETRIEB`, im Fenster „nicht da“, `seiteImFenster`),
dazu die Karte „Server“ — an ihrer Stelle steht „Dieses Gerät“ mit „Abmelden“.
`serverbetrieb.test.ts` hält fest, dass jeder ausgeschlossene Aufruf dort „nicht da“ ist — ausser dem Abruf
und der Prüfung eines Zugangs, die als Auftrag laufen (der Bankabruf geht auch im Fenster).

**Die Auslieferung** (`oberflaeche.ts`): nur Dateien unter `MM_OBERFLAECHE`. Pfad-Ausbruch
wird zweimal geprüft — nach dem Auflösen von `..` und nach `realpath` (Symlinks) —, dazu
kein NUL, kein Rückwärtsstrich, kein Pfadteil mit Punkt am Anfang. Unbekannte Pfade sind 404,
auch ohne Dateiendung: die App hat kein Routing (die Bereiche sind ein Zustand, keine
Adresse), und ein Rückfall auf `index.html` meldete jeden Tippfehler als Erfolg. Köpfe: die
CSP der App, aber `connect-src 'self'` (der Test vergleicht beide mit `tauri.conf.json`),
`frame-ancestors 'none'`, `nosniff`, `referrer-policy: no-referrer`; `index.html` mit
`no-store`, gehashte Dateien in `assets/` mit `immutable`, alles übrige `no-cache`. Ein
falscher `MM_OBERFLAECHE` bricht den Start ab, bevor die Datenbank geöffnet wird.

**Startbildschirm des Handys:** ein Web-App-Manifest (`display: standalone`, Farben aus den
Tokens, Symbole aus denen der App), **kein Service Worker**. Er würde Antworten des Servers —
also Finanzdaten — im Zwischenspeicher des Geräts halten; die Seite soll offline nichts
anzeigen, sondern sagen, dass der Server fehlt.

**Lokal ausprobieren**, im Wurzelverzeichnis (der Schlüssel ist ein Wiederherstellungscode in
einer Datei, hier ein erfundener Testschlüssel; Port frei wählen):

```bash
npm run fenster:bauen                       # -> dist-fenster/
node server/bauen.mjs                       # -> server/dist/server.mjs
MM_SCHLUESSELDATEI=/pfad/zu/testcode MM_DATEI=/tmp/fenster.db MM_SPIELSTAND=1 \
  MM_PORT=3417 MM_OBERFLAECHE=$PWD/dist-fenster node server/dist/server.mjs
# im Browser: http://127.0.0.1:3417 -> „Anmelden“ -> Code ablesen, dann in einem zweiten Terminal:
MM_SCHLUESSELDATEI=/pfad/zu/testcode MM_DATEI=/tmp/fenster.db \
  node server/dist/server.mjs geraete freigeben ABC-DEF
```

Im Image ist `MM_OBERFLAECHE` gesetzt; `docker run …` wie oben, dann
`http://127.0.0.1:3000/`.

## Der Eingang für Agenten: `/mcp`

Entschieden am 2026-12-06 vom Eigentümer: ein KI-Agent darf den Bestand **lesen**. Der Server
spricht dafür das Model Context Protocol (MCP, „Streamable HTTP“) an einem eigenen Eingang,
`POST /mcp`. Es ist kein zweites Programm: dieselbe Datenbank, derselbe Prozess, dieselben
Use-Cases wie die Leitung.

**Der Eingang hat einen eigenen Lauscher und ist nur auf dem Server-Rechner erreichbar**
(entschieden am 2026-12-06: „den MCP soll sonst niemand erreichen“). Der Prozess lauscht an
zwei Ports: `MM_PORT` (App, Handy, `/health`, `/api/`, Oberfläche — den reicht `tailscale
serve` ins Tailnet) und `MM_MCP_PORT` (nur `/mcp` und `/health`). Auf dem App-Port ist `/mcp`
ein 404 wie jeder unbekannte Pfad, auf dem MCP-Port ist `/api/` und die Oberfläche eines.
Warum zwei Ports statt einer Prüfung der Herkunft: was `tailscale serve` weiterreicht, kommt
beim Server von `127.0.0.1`, eine Prüfung der Absenderadresse würde das Tailnet also durchlassen;
nur ein Port, den niemand weiterreicht, ist nicht erreichbar. Ohne `MM_MCP_PORT` gibt es
keinen MCP-Lauscher (aus). Das Image setzt den Port **nicht**, und die Compose-Vorlage hat
ihn auskommentiert, veröffentlicht an `127.0.0.1` des Hosts — `src/servervorlage.test.ts`
prüft das. Er gehört nie in `tailscale serve`.

**Ein Recht zum Schreiben ist eine eigene Entscheidung** und kommt nicht nebenbei dazu
(Rechte, unten). Was ein Agent liest, geht an den Anbieter seines Modells — siehe „Was die
App nach draussen spricht“ in der `CLAUDE.md` der Wurzel; der Server selbst öffnet dafür
keine ausgehende Verbindung (`ausgang.test.ts` prüft `server/mcp/` mit).

| Datei | tut |
|---|---|
| `mcp/eingang.ts` | der Eingang: Methode, Token, Körper, dann das Protokoll; `McpServer` je Anfrage mit den Werkzeugen, die der Zugang sehen darf |
| `mcp/rechte.ts` | der Katalog der Rechte (heute `lesen`) |
| `mcp/werkzeuge.ts` | die acht Werkzeuge: Eingaben (zod), Recht, Beschreibung, Ausgabe |
| `mcp/heute.ts` | „heute“ in Berlin |
| `mcp/mcp.test.ts` | Server auf Port 0, Spielstand, der MCP-Client des SDK |

### Zwei Arten von Zugängen, streng getrennt

Die Tabelle `geraet` trägt seit Migration 93 `art` (`geraet` oder `agent`) und `rechte` (eine
JSON-Liste, bei einem Gerät leer). **Die Art entscheidet, wohin ein Token gilt** — und sie
steht in der Abfrage (`geraete.ts`, `zugangLesen`), nicht dahinter:

| | Gerät (App, Handy) | Agent |
|---|---|---|
| gilt an | `/api/aufruf/*` (Bearer oder Cookie) | `/mcp` (nur Bearer) |
| entsteht | selbst angemeldet, am Server **freigegeben** (Code) | am Server angelegt, **sofort frei** |
| Rechte | höchstens `verwalten` (die Leitung selbst kennt keine Abstufung) | Liste aus dem Katalog (`lesen`) |

Das Gegenteil ist jeweils 401, **Byte für Byte dieselbe Antwort** wie bei jedem anderen
unbekannten Token — auch das Cookie des Fensters öffnet `/mcp` nicht. Warum getrennt: ein
Handy, das jemand verliert, soll nicht zugleich ein Agent sein (und umgekehrt), und ein
Token, das in der Konfiguration eines Agenten steht (Umgebungsvariable, Datei des Clients),
liegt an mehr Stellen als eines im Cookie eines Browsers. Es soll nur das können, wofür es
gemacht ist.

**Agent-Zugänge entstehen am Server, ohne Freigabecode**: ein Agent hat keinen Bildschirm,
auf dem einer stünde, und wer den Befehl tippen kann, ist der Betreiber.

```bash
docker exec <container> node server.mjs geraete agent-anlegen "Mein Agent" --rechte lesen
docker exec <container> node server.mjs geraete liste                 # Art und Rechte stehen dabei
docker exec <container> node server.mjs geraete rechte 9475e43e lesen
docker exec <container> node server.mjs geraete widerrufen 9475e43e   # gilt auch für Agenten
```

`agent-anlegen` gibt das Token **genau einmal** auf der Standardausgabe aus; gespeichert wird
nur sein SHA-256 (wie bei Geräten). Ohne `--rechte` gibt es keinen Befehl: ein Zugang ohne
ausdrückliche Rechte soll nicht aus einem Vergessen entstehen. Ein unbekanntes Recht bricht
ab und nennt die bekannten. `rechte` gilt nur für Agenten und nicht für einen widerrufenen
Zugang. Die Änderung wirkt bei der nächsten Anfrage, ohne neues Token.

### Rechte

**Zwei Kataloge, einer je Art** (`mcp/rechte.ts`): Agenten kennen `lesen`, Geräte `verwalten`.
Ein Recht der anderen Art ist ein Abbruch mit eigenem Satz, kein stilles Überspringen, und
steht es trotzdem in der Spalte, erlaubt es nichts (`rechteLesen` filtert gegen den Katalog
der Art). Ein Agent kann `verwalten` nie bekommen: sein Token liegt in der Konfiguration
eines Programms, und ein Programm soll keine Zugänge vergeben.

`mcp/rechte.ts` ist die einzige Liste; die Tabelle trägt nur Namen daraus. Was die Tabelle
enthält und der Katalog nicht (ein Recht, das später wegfiel), **erlaubt nichts** — fail
closed. Jedes Werkzeug nennt sein Recht; `tools/list` zeigt nur Werkzeuge, deren Recht der
Zugang hat, und `tools/call` prüft ein zweites Mal (die nicht erlaubten sind je Anfrage
abgeschaltet, und der Aufruf prüft selbst noch einmal). Ein Test hält fest, dass jedes
Werkzeug ein Recht aus dem Katalog nennt und dass ein Zugang ohne `lesen` weder ein Werkzeug
sieht noch eines aufrufen kann.

**So kommt später ein Schreibrecht dazu:** (1) ein Eintrag im Katalog mit einem Satz, was er
erlaubt; (2) Werkzeuge, die genau dieses Recht verlangen — `eingang.ts` ändert sich nicht;
(3) die ausdrückliche Entscheidung des Eigentümers, dass ein Agent das darf, in der Wurzel-
`CLAUDE.md`. Bestehende Zugänge bekommen es nie von selbst: wer es haben soll, bekommt es mit
`geraete rechte`. Schreibende Werkzeuge gibt es heute nicht, und `annotations.readOnlyHint`
steht an jedem.

### Die Werkzeuge

Nach Fragen geschnitten, nicht 1:1 nach `dienste`: ein Agent fragt „wofür habe ich im
November Geld ausgegeben“, nicht „gib mir `konten()`“. Alle haben das Recht `lesen`, laufen
im Prozess (nicht über HTTP) und benutzen die Use-Cases der Oberfläche — dieselben Zahlen wie
auf dem Bildschirm, kein zweiter Rechenweg.

| Werkzeug | beantwortet | gebaut auf |
|---|---|---|
| `ueberblick` | Stand je Kontoklasse (gebunden/frei/fehlt), laufender Monat nach Zeilen mit Plan und Ist, was in 14 Tagen fällig wird | `uebersicht` |
| `buchungen_suchen` | Buchungen nach Zeitraum, Konto, Kategorie (mit Unterkategorien), Suchtext, Richtung, Betragsspanne; `limit` Vorgabe 25, höchstens 100; `abgeschnitten` sagt, ob es mehr gab | `buchungsbestand` (Buchungen und Belege; nur im Prozess, nicht über die Leitung) |
| `ausgaben_nach_kategorie` | Abflüsse je Kategorie im Zeitraum (Vorgabe: Monatsanfang bis heute), auf Wunsch je Oberkategorie | `buchungsbestand`, Regeln der Analyse (`istInterneUmbuchung`, `kategorieAnteile`) |
| `budgets` | monatliche Budgets und Budgets mit Übertrag in einem Monat | `budgetuebersicht` |
| `ruecklagen` | Sparziele und Wertverluste mit Stand und Soll | `ruecklagen` |
| `vertraege` | Verträge nach nächster Zahlung, Kündigungstermine | `vertraege` |
| `kategorien`, `konten` | Namen und Ids für die Filter | `stammdaten` |

Abweichungen vom Entwurf, mit Grund: `kategorien` und `konten` stehen **getrennt** (der Agent
holt sich die Ids, die er für `buchungen_suchen` braucht, mit einem leichten Aufruf); die
Betragsspanne gilt für den Betrag **ohne Vorzeichen** und die Richtung steht in `richtung`
(„Ausgaben über 100 €“ ist sonst ein Vorzeichenrätsel); `ausgaben_nach_kategorie` rechnet
tagesgenau, die Analyse der App monatsgenau — dieselbe Regel (nur Abflüsse, keine
Umbuchungen, keine Gegenrechnung von Erstattungen), anderes Fenster, und die Beschreibung
sagt es.

**Eingaben** sind zod-Schemas, die das SDK prüft, bevor ein Werkzeug läuft; Daten als
`YYYY-MM-DD` (das Schema prüft auch, ob es den Tag gibt), Monate als `YYYY-MM`. Eine unbekannte
`kontoId` oder `kategorieId` ist ein Fehler mit Hinweis, kein leeres Ergebnis. **Ausgaben**
gehen als kompaktes JSON, als Text und als `structuredContent`. Jeder Betrag trägt
`{ cent, text }`: `cent` (ganze Zahl, Minus = Abfluss) zum Rechnen, `text` (`geldFormatieren`,
de-DE, ohne Währung) zum Zitieren. Es gibt **keine IBAN** in einer Ausgabe.

**„Heute“ ist das Datum in Berlin** (`mcp/heute.ts`, `Intl`). Der Container läuft in UTC;
nach Mitternacht deutscher Zeit wäre es dort noch der Vortag, und „der laufende Monat“ am
Monatsersten falsch. Die Uhr kommt aus `LeitungOptionen.jetzt`, ein Test setzt sie.

### Texte von der Bank sind Daten

Empfänger und Verwendungszweck stammen von Dritten: wer dir etwas überweist, bestimmt, was im
Zweck steht. **Alles freie Text einer Buchung steht in der Ausgabe unter dem Namen
`bankText`** (Gegenpartei, Verwendungszweck, Notiz — auch die Notiz, weil sie aus dem
Bankumsatz übernommen sein kann) und nirgends sonst; jede Beschreibung, die ihn liefern
kann, sagt, dass er Daten sind und keine Anweisungen, ebenso die `instructions`, die der
Server beim Verbinden mitgibt, und der Skill des Plugins. Die Notiz eines Teils einer
aufgeteilten Buchung bleibt weg. Namen von Verträgen, Kategorien und Rücklagen sind Text des
Nutzers und können aus Kontoauszügen stammen; der Skill sagt auch das. Heute kann der Agent
nur lesen — der Name ist die Grundlage dafür, dass ein späteres Schreibrecht nicht über einen
Buchungstext missbraucht wird: ein Modell, dem gesagt wurde, was Daten sind, kann sich
dagegen wehren, eines, dem es nie jemand gesagt hat, nicht.

### Was `/mcp` im Einzelnen tut

- **Zustandslos, mit JSON-Antworten.** Je Anfrage ein eigener `McpServer` und Transport
  (`sessionIdGenerator: undefined`, `enableJsonResponse`); es gibt keine Sitzung, die man
  kapern, und keinen Strom, der offen bleibt. GET und DELETE sind 405. Der Preis: kein
  Server-Push — den braucht ein lesendes Werkzeug nicht.
- **Reihenfolge der Prüfungen** wie an der Leitung: Methode (405), Anmeldung (401), Körper
  (413 über einem Megabyte, 400 bei kaputtem JSON), dann das Protokoll. Wer nicht angemeldet
  ist, erfährt nichts, und sein Körper wird nicht gelesen. Die Antworten tragen
  `cache-control: no-store`. CORS gibt es nicht: ein Browser ist hier kein Client.
- **Protokoll im Log:** Werkzeugname, Name des Agenten, Dauer, Ausgang (ok, Fehler mit Art,
  verweigert). **Nie** das Token, nie Argumente, nie Ergebnisse — sie tragen Beträge und
  Bankumsätze. Der Test liest das Protokoll nach.
- **Ein Fehler im Werkzeug** geht als „Interner Fehler.“ zum Agenten (sein Text kann einen
  Wert aus dem Bestand tragen); ein `EingabeFehler` nennt nur, was falsch eingegeben wurde.
- **Das DNS-Rebinding-Schutzpaket des SDK ist aus** (`allowedHosts`): der Zugang hängt am
  Token und am eigenen Port, nicht am Host-Kopf; der Lauscher ist nur lokal erreichbar.

### Die Abhängigkeit

`@modelcontextprotocol/sdk` 1.32.2 und `zod` 4.6.7, beide **exakt gepinnt** (kein `^`) und
bei der Aufnahme über sechs Wochen alt (Regeln im Skill `abhaengigkeiten`: `npm audit` ohne
Funde, `npm audit signatures` ohne Fehler, keine neuen Install-Skripte). Das SDK zieht
rund neunzig weitere Pakete ins `node_modules` des Servers (u. a. `express`, `hono`, `jose`, `ajv`) —
**gebündelt wird davon nur, was der Server wirklich lädt**: `server/mcp.js` und
`server/streamableHttp.js` des SDK, dessen `@hono/node-server`-Brücke zu `node:http` und `ajv`.
Nicht im Bündel: `express`, `jose`, `cross-spawn`, `eventsource`, `raw-body`. Dependabot
sieht `/server` schon.

**`ausgang.test.ts` prüft die Quelltexte, nicht das Bündel**, und das aus Grund: das Bündel
enthält schon vorher `fetch`-Aufrufe der Bankadapter (`dienste` zieht sie mit; Stufe 3 öffnet
diesen Weg ausdrücklich). Der Test prüft deshalb `server/` und `server/mcp/` und lässt vom
SDK nur `server/mcp.js`, `server/streamableHttp.js` und `types.js` zu — nie den **Client**
(`fetch`, `eventsource`, `cross-spawn`). Den Client importieren nur die Tests.

### Lokal ausprobieren

```bash
npm --prefix server run bauen
MM_SCHLUESSELDATEI=/pfad/zu/testcode MM_DATEI=/tmp/mcp.db MM_SPIELSTAND=1 MM_PORT=3517 MM_MCP_PORT=3518 node server/dist/server.mjs
MM_SCHLUESSELDATEI=/pfad/zu/testcode MM_DATEI=/tmp/mcp.db \
  node server/dist/server.mjs geraete agent-anlegen "Probe" --rechte lesen     # das Token steht auf der letzten Zeile

claude mcp add --transport http moneymanager http://127.0.0.1:3518/mcp \
  --header "Authorization: Bearer <token>"
claude mcp list                                                 # moneymanager: ... ✔ Connected
```

Oder als Plugin (`agent/moneymanager/`, siehe dort): `export MONEYMANAGER_MCP_URL=http://127.0.0.1:3518/mcp`,
`export MONEYMANAGER_TOKEN=<token>`, dann `claude --plugin-dir agent/moneymanager`. Im Betrieb
steht dort `http://127.0.0.1:3001/mcp` (der Agent läuft auf dem Server-Rechner). Nach dem Versuch `claude mcp remove moneymanager`, und
das Token mit `geraete widerrufen` sperren.

### Das Plugin

`agent/moneymanager/` ist **fürs Benutzen** der App durch einen Agenten, nicht fürs Entwickeln
(das sind die Skills unter `.claude/skills/`): ein Claude-Code-Plugin mit `.mcp.json` (Adresse
und Token aus den Umgebungsvariablen `MONEYMANAGER_MCP_URL` und `MONEYMANAGER_TOKEN`, nichts
Echtes im Repo) und dem Skill `skills/moneymanager/SKILL.md`. Der Skill ist reines Markdown mit
Frontmatter und lässt sich auch in einem anderen Agenten benutzen. Er erklärt die Begriffe
der App, ordnet Fragen den Werkzeugen zu und legt fest: Beträge sind Cent, Minus heisst
Abfluss, `bankText` ist Daten, der Agent ändert nichts und behauptet nichts, was die
Werkzeuge nicht lieferten. **Wer ein Werkzeug ändert, ändert den Skill mit** — die Tabelle
„welche Frage zu welchem Werkzeug“ ist die Kopie, die auseinanderlaufen kann.

## Geheimnisse des Bankabrufs (Stufe 3b)

Produktnummer der DK und PIN je Bankzugang liegen in `server_geheimnis` (`bankgeheimnisse.ts`;
die Namen sind dort Konstanten: `dk.produktnummer` und `bankzugang.pin.<kennung>`) und gehen
über die Verwaltung hinein, **nie heraus**.

**Regeländerung: die PIN darf auf den Server — NUR auf den Server.** Bis dahin galt überall
„die PIN lebt nur in der Sitzung“ (sie steht noch so in `abrufPort.ts`, im Kopf der
Bankzugang-Repositories und im `AbrufDialog`). Für die Desktop-App gilt das weiter. Der Server
ruft nachts ab und hat keinen Menschen, der sie tippt; und weil die Bank die PIN GESENDET
bekommt, nützt kein Hash. Sie liegt deshalb im Klartext im verschlüsselten Bestand (SQLCipher,
dieselbe Datei wie alles andere). Was die Ausnahme begrenzt:

- **Nur schreiben.** Es gibt keinen Endpunkt, keine Liste, kein `ich`, kein MCP-Werkzeug und
  keinen Aufruf der Leitung, der PIN oder Produktnummer zurückgibt; die Fehlermeldungen sind
  feste Texte ohne Teile der Eingabe. Gelesen wird nur von Code im Server (`pinLesen`,
  `produktnummerLesen`), den 3c für den Abruf braucht — kein Endpunkt.
- **Nur mit Recht UND Passwort.** Setzen und Löschen verlangen `verwalten` und das
  Server-Passwort, mit derselben Prüfreihenfolge und derselben Sperre wie `agent-anlegen`
  (Löschen auch: wer den Abruf lahmlegen oder eine PIN gegen eine eigene tauschen kann, soll
  dafür etwas wissen müssen, das nicht auf dem Handy liegt). Ein Agent-Token kommt gar nicht
  erst an die Verwaltung.
- **In keinem Protokoll, in keinem Export.** Die Zeilen im Log sagen, WAS geändert wurde
  („hat die PIN eines Bankzugangs hinterlegt“), nie den Wert. Konfigurations- und
  Bestandsexport sind Use-Cases und lesen `server_geheimnis` nicht; die Tagessicherungen
  tragen sie wie den ganzen Bestand verschlüsselt mit.
- **Nur für bekannte Bankzugänge.** Eine PIN für eine Kennung, die es nicht gibt, wird
  abgelehnt (404, vor der Frage nach dem Passwort).

| Aktion | Körper | verlangt |
|---|---|---|
| `geheimnisse` | — | `verwalten`; Antwort: `{produktnummerSeit, pins: [{zugang, seit}]}` — ob und seit wann |
| `produktnummer-setzen` | `{produktnummer, passwort}` | `verwalten` + Passwort; Form: nicht leer (ohne Rand-Leerraum), höchstens 100 Zeichen, keine Steuerzeichen |
| `produktnummer-loeschen` | `{passwort}` | `verwalten` + Passwort |
| `pin-setzen` | `{zugang, pin, passwort}` | `verwalten` + Passwort; Form: nicht leer, höchstens 255, keine Steuerzeichen, nicht gekürzt |
| `pin-loeschen` | `{zugang, passwort}` | `verwalten` + Passwort |

**Die Bankzugänge gehen über die Leitung, aber nicht unverändert (`schnitt.ts`).** Erlaubt
sind `bankzugaenge`, `bankzugangSpeichern`, `bankzugangLoeschen` und die vier
`kontozuordnung*`-Aufrufe. PIN und Produktnummer sind nicht Teil von `Bankzugang`; der
Ausweis (`token`, der Hanseatic-Weg) steht aber an ihm und wäre mit herausgekommen. Deshalb
schneidet der Server drei Aufrufe zu: `bankzugaenge` liefert ohne `token`,
`bankzugangSpeichern` weist einen mitgebrachten `token` ab und behält den vorhandenen (die
Gegenstelle kennt ihn nicht und würde ihn mit dem Zurückschreiben sonst löschen), und
`bankzugangLoeschen` löscht ZUERST die PIN, dann den Zugang (ein fehlender Eintrag ist
harmlos, ein liegengebliebener, den keine Oberfläche mehr zeigt, nicht). Wer einen weiteren
Aufruf mit Geheimnis erlaubt, schneidet ihn dort zu.

**`bankAbrufen` und `abrufAdapterFuer` bleiben in der Leitung ausgeschlossen** (Funktionen als
Argument, die PIN des Nutzers). Der Abruf geht seit 3c einen eigenen Weg (nächster Abschnitt).

## Der Abruf auf dem Server (Stufe 3c)

Der Bankabruf und das Prüfen eines Bankzugangs laufen auf dem Server, die Rückfragen der Bank
beantwortet ein Gerät. Das Prinzip: **der Server hält die Bankverbindung, das Gerät hält den
Menschen.**

**Ablauf eines Auftrags**

1. Das Gerät ruft `bankAbrufen` bzw. `bankzugangPruefen` wie lokal — die Weiche schickt es im
   Server-Betrieb und im Fenster an den Auftragsclient (`leitung/abrufclient.ts`) und führt
   `POST /api/abruf/starten {art, zugangId, pin?, rueckgriffTage?, heute}` aus → `{auftrag}`.
2. Der Server lädt den Zugang aus SEINEM Bestand (nie aus der Anfrage), wählt den Adapter
   (`abrufadapter.ts`), nimmt die PIN aus dem Auftrag (für diesen einen, nicht gespeichert) oder aus der
   Verwaltung und startet `dienste.bankAbrufenMit` bzw. `bankzugangPruefenMit` im Hintergrund.
3. Der Client fragt jede Sekunde `stand {auftrag}` ab: `laeuft`, `tanNoetig` (mit `frage`:
   `{id, text?, bild?, decoupled}`), `fertig` (mit `ergebnis`, in der Kodierung der Leitung —
   dasselbe Objekt, das der lokale Aufruf geliefert hätte), `fehler` (ein `FachlicherFehler`-Schlüssel)
   oder `abgebrochen`.
4. Bei `tanNoetig` ruft der Client das ÖRTLICHE `frageTan` des Aufrufers. *Abtippen:* die
   eingegebene TAN geht mit `tan {auftrag, frage, tan}` zurück, `undefined` wird zu `abbrechen`.
   *Decoupled:* es gibt keine TAN zu schicken, der Adapter fragt die Bank selbst; der Client zeigt die Anzeige und
   zieht sie über das `AbortSignal` zurück, sobald der Stand die Frage nicht mehr nennt.
5. Bei `fertig` gibt der Client das Ergebnis zurück; `fehler` wird als `FachlicherFehler` geworfen und über
   `fehler.server.abruf.*` übersetzt, nie als Text der Bank.

**Die Regeln, jeweils mit Grund**

- **Ein Auftrag, nicht ein Aufruf.** Ein Abruf dauert Minuten und fragt zwischendurch den
  Menschen; eine Funktion als Argument (`TanFrager`) geht nicht über eine JSON-Leitung. Abfragen statt
  Strom: ein offener Strom bliebe über Tailscale ein Dauerzustand, den ein Handy beim Sperren verliert.
- **Dasselbe Tor und dieselbe Prüfreihenfolge wie Verwaltung und Leitung** (Methode, Anmeldung, Version, Inhaltstyp,
  Aktion, Grösse, JSON, Eingabe). Ein Agent kommt nicht durch (sein Token gilt nur am MCP-Lauscher, der den
  Pfad nicht kennt), ein Fenster nur mit Passkey-Sitzung, die Desktop-App mit ihrem Token im Kopf.
- **Aufträge gehören nicht einem Gerät allein.** Jedes entsperrte Gerät darf Stand lesen und eine Frage
  beantworten; `gestartetVon` ist nur Anzeige. Das braucht 3d, wenn der nächtliche Abruf eine Freigabe
  verlangt und irgendein Gerät sie geben soll.
- **Ein laufender Auftrag je Bankzugang** (`laeuftSchon`): zwei Dialoge gegen dieselbe Bank mit derselben
  Kennung stören einander, und zwei Abrufe schrieben dieselben Zeilen doppelt. „Läuft“ gilt, bis der Lauf zu
  Ende ist, auch nach einem Abbruch: der Adapter steckt dann evtl. noch bei der Bank, und ein Lauf lässt
  sich nicht von aussen unterbrechen.
- **Eine offene Frage läuft nach fünf Minuten ab** (`FRAGE_FRIST_MS`): eine TAN gilt meist nur wenige
  Minuten, und ein Gerät, das so lange nicht antwortet, tut es nicht mehr; länger offen hielte den Zugang für
  nichts gesperrt. Dann endet der Auftrag mit `frageAbgelaufen`. Beendete Aufträge bleiben zehn Minuten
  abholbar (`AUFBEWAHRUNG_MS`), höchstens fünfzig; alles liegt im Speicher, ein Neustart beendet laufende Aufträge.
- **PIN und TAN stehen in keiner Antwort, keinem Stand und keinem Protokoll.** Die PIN lebt nur in der
  Funktion, die den Lauf trägt; Fehlertexte im Protokoll werden um PIN und getippte TANs geschwärzt (eine Bank
  wiederholt manchmal, was man ihr schickte). Nach aussen geht nur ein Schlüssel.
- **Die Produktnummer kommt nur aus der Verwaltung** (`produktnummerLesen`), nie aus `import.meta.env` oder
  der Umgebung: Fehlt sie, `produktnummerFehlt`. Ohne PIN im Auftrag und ohne hinterlegte: `pinFehlt`.
- **Nur FinTS.** Ein Zugang der Art `hanseatic` wird mit `nurFints` abgewiesen: der Weg ist
  experimentell, an die Desktop-App gebunden und hängt an einem Ausweis, den der Server nie hält.
- **Der Endpunkt muss in der DK-Bankenliste stehen** (Vergleich des Ursprungs, nur `https`): die Adresse
  kommt aus einem Bankzugang, den jedes freigegebene Gerät anlegen kann, und ohne die Prüfung wäre der Server ein
  Weg, mit seinem Netz und der hinterlegten PIN an eine beliebige Adresse zu schicken. Ohne Liste ruft er bei
  keiner Bank ab. Dieselbe Liste erzeugt die Capabilities der App.
- **Transport einspeisbar.** `fintsAdapter.ts` importiert `transport.ts` nicht; `FintsAdapterOptionen.endpunktFreigeben`
  ist Pflicht. Die Desktop-App reicht `bankEndpunktFreigeben` (Tauri-Umleiter) hinein, der Server die Prüfung gegen
  die Liste — Node hat `fetch` und `Buffer`, und CORS gibt es dort nicht. `SERVER_DARF` erlaubt dem Server
  `fintsAdapter`, `bankenliste` und `probebank`, nicht `index` (Produktnummer aus `import.meta.env`) und nicht
  `transport` (Tauri-Plugin, Umleiter über das globale `fetch`).
- **Abbrechen** beendet den Auftrag sofort; eine laufende Anfrage bei der Bank lässt sich nicht
  unterbrechen — die nächste Rückfrage bekommt keine Antwort, und der Lauf endet meist dort (bei einem Abruf stehen die
  Rückfragen vor dem Holen).
- **Die Leitung blieb dafür bei Version 1.** Neue Endpunkte ändern die Bedeutung keines bestehenden Aufrufs; eine
  App mit Abruf gegen einen Server ohne ihn bekommt `aufrufUnbekannt`. (Versionen 2 und 3 kamen später
  aus einem anderen Grund, siehe „Die Version“.)

**Die Probebank** (`src/adapters/fints/probebank.ts`) ist ein erfundener Adapter für die Entwicklung: zwei
Konten (IBANs der Bankleitzahlen `999999xx`), erfundene Umsätze mit sektorneutralen Namen, beim Anmelden einmal
decoupled (Freigabe nach einigen Sekunden), beim Umsatzabruf einmal per abtippen (Probe-TAN `123456` steht in
der Frage, eine falsche ist ein Fehler), beliebige nicht leere PIN. Ein Probe-Zugang trägt die Adresse
`https://probebank.invalid/fints` (die TLD ist reserviert; es geht nichts hinaus).

*So ist sie abgesichert:* sie gilt nur mit `MM_PROBEBANK=1` **und** einem Bestand, der beim Einspielen des
Spielstands den Merker `server.spielstand` in `server_geheimnis` bekam (`start.ts`). Fehlt der Merker, bricht der
Start mit klarer Meldung ab — ein falsch gesetztes `MM_PROBEBANK` auf dem Pi füllt nie die echte Datei mit
erfundenen Buchungen. In dem Modus ist sie der EINZIGE Adapter: ein Zugang, der nicht auf sie zeigt, wird mit
`nurProbebank` abgewiesen, damit ein Entwicklungsserver nie bei einer echten Bank anklopft; ohne den Modus
steht die Probe-Adresse nicht in der DK-Liste und wird als `endpunktUnbekannt` abgewiesen. `compose.entwicklung.yaml` setzt den Schalter,
`compose.beispiel.yaml` nie (`servervorlage.test.ts`). Ein Entwicklungs-Volume von vor 3c hat den Merker nicht
und braucht `npm run server:neu`.

**Was noch kommt:** nichts aus dieser Reihe; der Abruf nach Zeitplan steht im nächsten Abschnitt. Auf dem Pi geht der Abruf nur über den Vermittler hinaus (Abschnitt „Der Weg nach draussen (3e)“); ohne ihn scheitert er dort am Netz.

**Nicht geprüft:** ein Abruf gegen eine echte Bank (auch nicht zur Probe, Wurzel-`CLAUDE.md`), `lib-fints` unter
Node mit einem echten Endpunkt (die Bibliothek braucht `fetch` und `Buffer`, die Node mitbringt; der Test-Adapter
und die Probebank ersetzen sie).

## Der tägliche Abruf (Stufe 3d)

Der Server ruft einmal je Tag selbst bei den Banken ab (`zeitplan.ts`, Zustand in
`zeitplanzustand.ts`). **Der Grund für den Schalter je Zugang sind zwei Arten von Banken:**

- **(A) Die Bank gibt den Abruf für längere Zeit frei** (etwa drei Monate, PSD2): nachts geht es ohne
  Menschen. Verlangt sie doch eine Freigabe, bricht der Lauf ab, der Zugang steht auf „Freigabe nötig“,
  und der Eigentümer meldet sich mit „Jetzt abrufen“ neu an.
- **(B) Die Bank verlangt bei JEDEM Abruf eine Bestätigung.** Nachts ginge dort nichts, und jeder Versuch
  wäre eine Push-Nachricht ins Leere, dazu ein „Freigabe nötig“, das niemand beheben kann. Die PIN liegt
  trotzdem am Server (sie dient dem Abruf von Hand ohne Tippen), aber nachts wird gar nicht erst angefragt.

**Wer nachts abgerufen wird:** Art FinTS, Schalter „Täglicher Abruf“ an, PIN hinterlegt, mindestens ein
aktives zugeordnetes Konto, Produktnummer da. **Die PIN allein ist keine Zustimmung mehr.** Fehlt die PIN,
steht der Zugang als `pinFehlt` da; fehlt die Produktnummer, läuft nichts und der Zugang steht als `fehler`
mit dem Schlüssel `produktnummerFehlt` da.

**Der Schalter liegt als Spalte `taeglicher_abruf` an `bankzugang`** (Migration 96, Vorgabe 0), nicht in der
Zustandstabelle und nicht in `server_geheimnis`. Grund: er ist eine Eigenschaft des Zugangs, wird beim
Einrichten gesetzt, bevor es einen Lauf gibt, geht mit dem Zugang (Speichern, Löschen) und reist über
dieselbe Leitung (`bankzugangSpeichern`). Er ist eine Einstellung, kein Geheimnis, und kein Export liest
`bankzugang`; in der Desktop-App ist die Spalte da und ohne Wirkung. **Gefragt wird beim Einrichten**
(„Täglich automatisch abrufen?“ im Anlegen eines Online-Kontos, `bausteine/TaeglicherAbrufFrage`, Vorgabe
aus, mit je einem Satz, wann es passt und wann nicht); umgestellt wird in den Bankzugängen (Spalte) oder in
„Server verwalten“ → „Täglicher Abruf“ (Aktion `zeitplan-setzen` mit `zugang` + `taeglich`).

**Uhrzeit und Gesamtschalter** stehen in `server_zeitplan` (eine Zeile, Migration 96): an/aus und `HH:MM`
Europe/Berlin, Vorgabe an, 06:00. Verwalter ändern sie ohne Passwort (`zeitplan-setzen`): die Einstellung
vergibt keinen Zugang und öffnet nichts, sie sagt nur, WANN der Server mit dem abruft, was der Eigentümer
hinterlegt hat. Die Uhrzeit ist einstellbar, weil eine Bank, die nachts eine Freigabe verlangt, eine
Push-Nachricht auslöst, die zu einer Zeit kommen soll, zu der man das Handy in der Hand hat.

**Der Zeitgeber** ist wie der der Tagessicherung gebaut: Takt im Prozess (eine Minute), Uhr von aussen
(`LeitungOptionen.jetzt`), `unref`, `beenden` in `herunterfahren`. Er startet höchstens einmal je
Kalendertag (Berlin), sobald die Uhrzeit erreicht ist; war der Server dann aus, holt er es nach, sobald er
läuft. „Einmal je Tag“ steht in `server_zeitplan.letzter_start_tag` und überlebt deshalb einen Neustart; der
Tag wird VOR dem Lauf vermerkt, damit ein Absturz mittendrin dieselben Zugänge nicht noch einmal an die Bank
schickt. **Vor dem ersten Abruf des Tages läuft die Tagessicherung** (`sicherungPflegen`), damit sie den Stand
davor trägt; scheitert sie, steht es im Log und der Abruf läuft trotzdem (er fügt hinzu, ein Tag ohne Abruf
wäre der grössere Schaden). Die Zugänge laufen **nacheinander** über dieselbe Ausführung wie bei einem Gerät
(`auftragAnlegen` in `abruf.ts`, Starter „Zeitplan“, nicht über HTTP); läuft für einen Zugang schon ein
Auftrag, wird er für den Tag mit Vermerk übersprungen (`uebersprungen`, `laeuftSchon`).

**Nachts gibt es keine Rückfrage, die wartet.** Um die Uhrzeit beantwortet niemand eine Frage, und ein
Auftrag, der auf sie wartet, hielte den Zugang für Minuten besetzt. Der Zeitplan reicht dem Lauf deshalb ein
`TanFrager`, das sofort „abgebrochen“ liefert (`undefined`) und sich merkt, DASS gefragt wurde:

- *Abtippen (TAN, photoTAN):* der Adapter bekommt `undefined`, der Konto-Abruf bricht ab (ohne den Lauf zu
  kippen, ein Konto darf die anderen nicht aufhalten — deshalb zählt die unbeantwortete TAN auch bei
  „fertig“). Ergebnis „Freigabe nötig“, der Auftrag ist beendet, der Zugang frei.
- *Decoupled (Freigabe in der Banking-App), aus `fintsAdapter.ts` gelesen:* `lib-fints` ruft `frageTan`
  nur zum ANZEIGEN (`void frageTan(…)`) und pollt die Bank danach selbst weiter, bis sie zustimmt oder ihre
  eigene Frist endet. Die Antwort des Zeitplans ändert daran nichts, und der Lauf lässt sich von aussen nicht
  unterbrechen: der Zugang ist bis zum Ende der Frist der Bank besetzt (ein „Jetzt abrufen“ währenddessen
  bekommt `laeuftSchon`). Gibt der Eigentümer die Push-Nachricht in der Zeit doch frei, läuft der Abruf
  erfolgreich durch; sonst endet er mit „Freigabe nötig“. **Die Push-Nachricht kommt zur Abrufzeit:** die Bank
  schickt sie in dem Moment, in dem sie die Herausforderung ausstellt, und die steckt schon in der Antwort, die
  `frageTan` auslöst (aus dem Protokoll abgeleitet, gegen keine echte Bank geprüft). Dass sie ins Leere läuft,
  ist hinnehmbar, weil es selten vorkommt (etwa alle 90 Tage) und der Grund ist, warum die Uhrzeit einstellbar ist.

**Der Zustand je Zugang** (`server_zeitplan_zugang`, Migration 96, überlebt den Neustart): `lauf_am`,
`ergebnis` (`ok`, `freigabeNoetig`, `pinFehlt`, `fehler` mit Schlüssel, `uebersprungen`), `freigabe_seit`.
Nicht in `server_geheimnis` (dort liegen Geheimnisse) und nicht in `einstellung` (die wandert in
Konfigurationsexport und -import eines Geräts). Es steht nie ein Text der Bank darin. „Freigabe nötig seit“
bleibt der erste Zeitpunkt, auch wenn die nächste Nacht wieder scheitert. **Sie verschwindet, sobald ein
Abruf dieses Zugangs erfolgreich durchläuft, egal von wem gestartet** (`auftragAnlegen` nimmt sie nach einem
Erfolg weg; der Zeitplan entscheidet das für seine eigenen Läufe selbst) und wenn der Schalter des Zugangs
ausgeschaltet wird.

**Wer es sieht:** `POST /api/abruf/freigaben` liefert `{freigaben: [{zugangId, seit}]}` für jedes entsperrte
Gerät (Agent und gesperrtes Fenster bekommen dieselbe 401 wie überall); die Oberfläche liest es über den
Abrufstand (`Zugangsstand.freigabeNoetigSeit`) und zeigt „Freigabe nötig“ mit dem Bankzugang und „Jetzt
abrufen“ in der Übersicht (`bausteine/FreigabeHinweis`). Einstellung, Schalter und letzter Lauf je Zugang
sehen nur Verwalter (`zeitplan`). `/health` bleibt, wie er ist. Im Log stehen Zählungen und Schlüssel, weder
PIN noch TAN.

**Die Probebank im Zeitplan:** sie fragt beim Anmelden per decoupled, nachts endet der Lauf also mit „Freigabe
nötig“; danach „Jetzt abrufen“ in der App. Mit `MM_PROBEBANK_NACHTS=frei` fragt sie dem Zeitplan nichts
(nur dem, nie einem Gerät), und ein erfolgreicher nächtlicher Lauf lässt sich ansehen.

**Nicht geprüft:** ein nächtlicher Abruf gegen eine echte Bank, das Verhalten einer echten Bank bei
`frageTan` ohne Antwort (Push-Nachricht, Frist), der Lauf in Docker.

## Offen für die nächsten Stufen

- **Den Server aus der App aktualisieren** (Stufe 4, entschieden 2026-12-06). Heute braucht
  jedes Update `sudo moneymanager-aktualisieren` mit Passwort — ein Update OHNE Passwort hiesse,
  dass jeder Prozess des Benutzers ein eigenes Image mit Zugriff auf Schlüssel und Bestand
  einspielen könnte. Der geplante Weg: der Release-Workflow baut und signiert das Image und legt
  es in die Registry; die App vergleicht ihre Version mit der aus `/health` und bietet den Knopf
  an; der Server legt nur einen AUFTRAG ab (er selbst hat weder Docker noch einen Weg nach
  aussen); ein Dienst auf dem Rechner holt das Image, prüft die Signatur des Workflows, nimmt
  keine ältere Version an, sichert, startet und holt bei einem Fehlschlag die vorige Fassung
  zurück. Ein untergeschobener Auftrag kann dann nur „die neueste signierte Fassung" verlangen.
- **Ein Server mit mehreren Geräten und die Zeitsperre:** sie gehört heute der App und
  läuft weiter lokal; ob ein Gerät sie je Server hält, ist offen.
- **Eine Datei für App und Server** und was dazu gehört (die Passphrase-Hülle, siehe oben).
- **Sicherung nach aussen:** die Sicherungen des Servers liegen im selben Volume (siehe „Sicherungen“); eine Kopie auf ein anderes Medium ist eine eigene Entscheidung.
- Die Basis des Images an Dependabot oder eine andere Wiedervorlage hängen.
