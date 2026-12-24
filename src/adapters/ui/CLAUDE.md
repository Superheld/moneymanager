# `ui/` — die Oberfläche

## Die Grenze, die hier gilt

**Die UI importiert weder `core/` noch `adapters/persistence/`.** Alles kommt aus genau zwei
Richtungen:

- `../../application` — Vokabular (Domänentypen, wertfreie Helfer) und Use-Case-Typen
- `../dienstzugang` — die gebundenen Aufrufe, **die Tür**. Sie führt jeden Export von
  `dienste.ts` unter demselben Namen; ob ein Aufruf lokal läuft oder über die Leitung zum
  Server geht, entscheidet sie, nicht die Seite. `dienste.ts`
  selbst importiert die Oberfläche nicht (`architektur.test.ts`): eine Seite, die daran
  vorbeiginge, läse im Server-Betrieb still den Bestand dieses Rechners. Was die Tür sonst
  noch anbietet: `serverBetrieb()` (arbeitet die App gerade mit dem Server?), damit eine
  Seite ausblenden kann, was dort nicht geht, statt einen Fehler zu werfen, und
  `fensterBetrieb()` (läuft die Oberfläche als Fenster im Browser, vom Server ausgeliefert?):
  dort fehlt zusätzlich, was nur die Desktop-App hat (Updater, Passphrase).

Was AUSWÄHLT oder RECHNET, liegt hinter einem Use-Case, auch beim reinen Lesen: eine Seite
bekommt fertige Sichten, keine Rohteile. Eine Domänenregel, die die UI umgehen KANN, umgeht
sie irgendwann. Geprüft in `src/architektur.test.ts` werden davon die Schichtgrenzen (die
Ausnahmeliste dort ist leer) und, seit 2026-12-07, was die Oberfläche aus `application/`
holt (unten).

## Die Oberfläche zeigt nur an

**Die Oberfläche rechnet nicht über Bewegungsdaten — sie fragt nach dem Ergebnis.**
Bewegungsdaten sind alles, was mit der Zeit wächst: Buchungen, Belege, Zahlungsspuren,
Wertreihen, die Vorhersagen eines Trainings. Gerechnet wird am Ort der Daten, im Use-Case,
und über die Tür kommt nur das Ergebnis: in der Desktop-App im selben Prozess, im
Server-Betrieb auf dem Server.

Der Grund: in der Desktop-App fällt eine Rechnung in der Oberfläche nicht auf, alles läuft
in einem Prozess. Im Server-Betrieb ginge dafür bei jedem Öffnen der ganze Buchungsbestand
über die Leitung, der Server kodierte ihn, das Handy packte ihn aus, für Teile, die oft nie
aufgehen. Jede Seite fragt deshalb je Handlung nach (unten, „Laden").

Zwei Hälften:

1. **Was die Oberfläche aus `application/` holt, nimmt einen Wert oder einen Datensatz.**
   Erlaubt sind Konstanten, Umformen (Geld, Datum, ein Wort), einen Datensatz befragen, den
   der Bildschirm zeigt, in Stammdaten nachschlagen (Konten und Kategorien wachsen nicht mit
   der Zeit) und die Vorschau auf eine Eingabe oder eine Importdatei. Die Liste steht nach
   diesen Arten in `src/architektur.test.ts` („Die Oberfläche zeigt nur an"); ein neuer
   Name macht den Test rot, bis entschieden ist, welche Art er ist — oder bis er ein
   Use-Case geworden ist. Was über Bewegungsdaten rechnet, stünde als
   `RECHNUNG_ALTLAST` in `src/architektur.altlast.ts`, je Thema mit dem Abbau. **Sie ist
   leer.** Dass der Test bei leerer Liste noch etwas sieht, beweist er an einer erfundenen
   Datei (eine Probe im Ordner des Trainings, nur für den Testlauf), die einen Helfer über
   Bewegungsdaten holt und rot werden muss.
2. **Eine Antwort wächst nicht mit dem Bestand.** Was eine Liste zeigt, die mit der Zeit
   länger wird (die Buchungen eines Kontos oder einer Kategorie), kommt seitenweise oder für einen
   Zeitraum. Geprüft in `src/adapters/antwortgroesse.test.ts`: jeder Aufruf der Leitung ist
   dort lesend oder schreibend eingeteilt, und jeder lesende läuft gegen den Spielstand über
   18 und über 54 Monate. Wächst seine Antwort um mehr als ein Zehntel und ein Kilobyte, ist
   er rot — ausser er steht in `GROESSE_ALTLAST` (`src/architektur.altlast.ts`), je
   Bildschirm mit dem Abbau. Ein neuer Aufruf ist rot, bis er eingeteilt ist. **Auch diese
   Liste ist leer.** Dass die Messung bei leerer Liste noch etwas sieht, prüft der Test
   selbst: der ganze Buchungsbestand (`buchungsbestand`, nicht über die Leitung), über beide
   Spielstände gemessen, muss die Grenze reissen, und die Aufrufe, die nur mit Inhalt etwas
   sagen (Modell, Läufe, Wörter, Verwechslungszeilen, ein Training), müssen gegen den
   Spielstand eine Antwort mit Inhalt liefern — sonst verglichen zwei leere Antworten
   nichts.

   **Dazu eine feste Obergrenze** (seit 2026-12-13, `ANTWORT_GRENZE`, 8 KiB kodiert, in
   beiden Spielständen). Nicht zu wachsen reicht nicht: eine Antwort kann gleich gross
   bleiben und trotzdem den ganzen Kategorienbaum, die Vormerkungen aller Konten und je
   Zeile die Lücken zwischen allen Ankern tragen, nach jeder Änderung neu. Was darüber
   liegt, steht mit einem Satz Grund in `GROESSE_AUSNAHMEN` (`src/architektur.altlast.ts`);
   eine Ausnahme, die darunter liegt, ist rot. Die Grenze ist so gewählt, dass
   Kategorienbaum und Kontoliste zusammen sie reissen — das prüft der Test selbst. Mehrere
   Ausnahmen tragen den Baum noch ganz neben ihrer Liste; der Weg heraus ist
   `kategorienliste`, einmal beim Öffnen geholt.

   **Wer einen Eintrag in eine der beiden Listen setzen will**, begründet im Feld `abbau`,
   warum die Rechnung heute nicht am Ort der Daten stehen kann (bzw. warum die Antwort mit
   dem Bestand wachsen muss) und wann sich das ändert. Was neu gebaut wird, gehört nicht
   hinein.

**Was die erste Hälfte nicht sieht:** wie ein erlaubter Helfer benutzt wird. `istLoeschbar`
über jedes Konto zu rufen, ist harmlos, denselben Griff über jede Buchung zu tun, ist eine
Rechnung über den Bestand, obwohl der Helfer nur einen Datensatz nimmt. Dagegen steht die zweite Hälfte: eine Oberfläche, die die
Liste nicht bekommt, kann nicht über sie rechnen.

**Warum nicht einfach jede reine Funktion in der Oberfläche erlauben** — sie ist ja dieselbe
Funktion wie im Use-Case, nichts wird neu erfunden. Weil die Frage nicht mehr nur ist, WER
rechnet, sondern WO: eine Rechnung in der Oberfläche braucht ihre Eingabe in der Oberfläche,
und im Server-Betrieb heisst das, den Bestand über die Leitung zu schicken.

## So wird hier gebaut

Bevor eine neue Komponente entsteht, in dieser Reihenfolge:

1. **Im Bausteinkatalog nachsehen** (`neu/CLAUDE.md`, „Bausteine"; für das Training
   `bausteine/CLAUDE.md`). Gibt es etwas für diesen Zweck, wird es benutzt.
2. **Passt es nicht ganz, wird der Baustein erweitert, nicht kopiert.** Eine zweite Fassung
   „fast wie die andere" sieht an zwei Stellen verschieden aus, und eine Verbesserung an der
   einen erreicht die andere nie.
3. **Neu gebaut wird im Bereichsordner.** Braucht es ein zweiter Bereich, wandert es nach
   `bausteine/`, gemessen, nicht geschätzt.
4. **Rechnen und Auswählen gehört nicht hierher** (oben): fehlt der Wert, fehlt ein Feld in
   der Antwort des Use-Cases, oder ein kleiner Use-Case, den die Seite auf eine Handlung hin
   fragt.
5. **Texte in `src/i18n/i18n.ts`**, de und en zugleich; Platzhalter mit `{{doppelt}}`.
6. **In allen vier Formen ansehen** (`neu/CLAUDE.md`): Handy, Tablet hoch und quer, Rechner.
7. **Test über die Oberfläche bis ins Schema** (unten), gesucht nach Daten und
   i18n-Schlüsseln, nicht nach Wortlaut.

## Gliederung — was wo liegt

| Ordner | was |
|---|---|
| `neu/` | die Oberfläche: der Rahmen mit der Registrierung der Bereiche (`neu/bereiche.tsx`), darunter ein Ordner je Bereich und `neu/bausteine/` (Regeln in `neu/CLAUDE.md`). Der Ordner heisst so aus der Zeit, als sie neben einer älteren stand; für die Rangfolge ist er eine Ebene, kein Bereich |
| `training/` | die Werkbank der Kategorie-Erkennung (Regeln in `training/CLAUDE.md`). Sie öffnet sich aus den Einstellungen, `App.tsx` reicht sie herein; fachlich ist sie `klassifikator/` wie in Kern und Anwendung |
| `zugang/` | was VOR der Oberfläche steht: Sperrbildschirm und Zeitsperre der Desktop-App, Anmeldung und Passkey-Sperre des Fensters |
| `bausteine/` | was sich `neu/`, `training/` und `zugang/` teilen: Einstellungen, Laden, Meldungen, Auswahl, Datum, Dialog (Regeln in `bausteine/CLAUDE.md`) |

**Das Tor steht vor dem Rahmen** (`App.tsx`): Passphrase, Passkey, gestörter Server und
Zeitsperre gibt es einmal, und kein Bereich kennt sie. Sperren kann ein Bereich über
`useRahmen().sperren`.

Die bereichsübergreifenden Wächter (`bedienteile`, `farbregel`, `schriftgroessen`,
`trefferflaechen`, `kartenschachtelung`, `jsxkommentar`) liegen direkt in `src/adapters/ui/`.

## Rücklagen und Budgets — eine Sache, ein Wort

Eine Sache heisst überall wie ihr Bereich. Ein **Budget** ist ein Betrag je Monat für eine
Kategorie, monatlich oder **mit Übertrag** (der Rest geht in den nächsten Monat mit). Eine
**Rücklage** legt für eine Sache zurück und wird abgeschlossen. Was sich ansammelt und
weiterläuft, ist ein Budget; „läuft weiter" und „wird abgeschlossen" gibt es in der Oberfläche
nicht. Jeder Bereich schlägt nur vor, was in ihm landet, und keiner öffnet das Formular des
anderen. Welcher Bereich welchen Text zeigen darf, prüfen die Modulgrenzen
(`src/architektur.test.ts`).

## Zahlen anzeigen

**`useGeld()`** und **`useProzent()`**, nie eigenes `toFixed`, nie an der Locale-Schicht vorbei:
`toFixed` schreibt „12.5 %", wo im Deutschen „12,5 %" steht. In `neu/` nimmt man dafür `Betrag`.

**Eine Zahl wird nicht gefärbt.** Eine grüne Zahl sagt nur „grün", ein Dauergrün liest nach zwei
Wochen niemand mehr, und dann fällt das Rot daneben auch nicht mehr auf. Was eine Zahl bedeutet,
steht als Wort daneben („drüber", „fehlt"). Die eine Ausnahme ist der Betrag an einem
überzogenen Balken, und auch dort steht das Wort dabei. `farbregel.test.ts` hält die Bereiche in `neu/`, die
auswerten, von den vier Farb-Tokens für gut und schlecht frei; Balken färbt der Baustein.

## Bedienteile: Base UI, wo immer es eines gibt

**Base UI (`@base-ui/react`) ist die einzige UI-Bibliothek im Projekt**, und sie liefert
ausschliesslich MECHANIK — kein Aussehen. Alles Sichtbare kommt weiterhin aus `app.css`
und den Tokens.

**Die Regel (seit 2026-11-10): Hat Base UI ein Bedienteil für den Zweck, steht es unter
unserem Baustein — auch dort, wo der Eigenbau heute funktioniert.** Der Preis eines
Eigenbaus zeigt sich an Stellen, die mit der Maus niemand bemerkt: ein Knopf, der sich mit
einem nativen `disabled` sperrt, wirft den Fokus auf `<body>`. Base UI hat die Antwort
darauf (`focusableWhenDisabled`). Tastatur, ARIA, Fokus und Sperren sind genau die Hälfte
eines Bedienteils, die man beim Eigenbau vergisst — und die Bibliothek ist dafür schon da.

Drei Dinge, die dazugehören:

- **Gekapselt, nie direkt.** Eine Seite importiert `Knopf`, nicht `@base-ui/react/button`.
  Der Baustein trägt unsere Props (deutsch, wo sie Fachliches sagen: `laeuft`,
  `gesperrt`), die Klassen und die Entscheidungen; wird die Bibliothek je getauscht, ist
  es eine Datei je Bedienteil.
- **Das Aussehen hängt an Base UIs Datenattributen**, nicht an Pseudoklassen, wo die beiden
  auseinanderlaufen: gesperrt heisst `[data-disabled]`, weil Base UI über `aria-disabled`
  sperrt und `:disabled` deshalb nie greift. Wer eine Regel schreibt, sieht im
  `…DataAttributes.d.ts` des Teils nach, was gesetzt wird.
- **Eigenbau bleibt, wo Base UI nichts hat** — und das gehört dann begründet: der Kalender
  im `Datumsfeld` (es gibt keinen Datepicker), `DataTable` (keine Tabelle). Was Base UI
  liefert, kommt trotzdem von dort: der Kalender sitzt in einem Base-UI-`Popover`.

Die Kapselung ist in `neu/` je Aufgabe geschnitten (`Blatt`, `Formular`, `Wahlknoepfe` …,
Katalog in `neu/CLAUDE.md`), in `bausteine/` je Bedienteil (`Auswahl`, `Datumsfeld`, `Modal`,
`Kaestchen`, `Registerleiste`, `Button`). `bedienteile.test.ts` lässt rohe Knöpfe, native
Auswahl-, Kästchen- und Zahlenfelder und von Hand gesetzte Rollen nirgends durch.

**Was bewusst Eigenbau bleibt:** der Kalender im `Datumsfeld` (kein Datepicker in Base UI; er
sitzt in einem Base-UI-`Popover`) und `DataTable` (keine Tabelle). **Kein Tooltip-Baustein**:
`title` trägt so weit; wer einen baut, nimmt `Tooltip`.

**Kästchen sind in Tests keine `<input>` mehr.** Base UI rendert ein `span` mit Rolle und hängt
ein verstecktes `input` daneben: `.checked` gibt es am gefundenen Element nicht
(`toBeChecked()` liest `aria-checked`), und `getByLabelText` findet zwei Elemente. Gegriffen
wird über `getByRole("checkbox", { name })`.

**Tests wählen in einer `Auswahl` über `auswahlWaehlen`** aus `testwerkzeug/harness`:
`userEvent.selectOptions` greift nicht, weil sie ein Knopf mit einer Liste im Portal ist. Der
Helfer sucht die Liste über ihre Klasse und übergeht eine, die gerade zugeht
(`:not([data-closed])`). Ein `Datumsfeld` zeigt die Landesschreibweise; getippt werden darf ISO.

## Ein Datum formatiert `useDatum()`, nichts sonst

Dieselbe Regel wie bei `useGeld` und `useProzent`. Eine eigene Formatierung, auch wenn sie
nur vier Zeilen lang ist, steht sonst in vielen Varianten quer durch die Oberfläche, jede
für sich plausibel, und jede schreibt die deutsche Reihenfolge fest: in einer englischen
Oberfläche steht dann `28.09.2026`, wo `9/28/2026` hingehört. Das ist nicht dieselbe
Unsauberkeit wie ein falsches Dezimalzeichen, sondern schlimmer: `05.03.` und `03/05/` sind
dieselben Ziffern mit anderer Bedeutung. Auch ein ISO-Datum steht nie **roh** in der
Oberfläche.

Drei Formen, und die Wahl gehört dem Aufrufer:

| | zeigt (de) | wofür |
|---|---|---|
| `mitJahr` | `28.09.2026` | eine Zeile ohne Zusammenhang, aus dem sich das Jahr ergäbe |
| `kurz` | `28.09.26` | Listen, in denen das Jahr zählt und die Spalte schmal ist |
| `ohneJahr` | `28.09.` | Fenster von höchstens ein paar Monaten |

**`ohneJahr` ist kein Sparformat, sondern eine Aussage:** wer es nimmt, behauptet, dass das
Jahr aus dem Zusammenhang folgt. Eine Liste über Jahre hinweg
nimmt deshalb `mitJahr`.

Gerechnet wird in UTC (`Date.UTC` plus `timeZone: "UTC"`), wie im `Datumsfeld`: ein
ISO-Datum ist ein Kalendertag und keine Zeitangabe. Ohne die feste Zone zieht ein Rechner
westlich von Greenwich jeden Tag um einen zurück.

## Farben nur über Tokens — und das dunkle Schema

**Seit 2026-11-10 folgt die App dem dunklen Schema des Systems** (`prefers-color-scheme`,
kein eigener Schalter). Möglich war das, weil die Farben in Tokens liegen: der dunkle Satz
steht in `styles/tokens/colors.css` und `shadow.css` unter derselben Medienabfrage und
überschreibt dieselben Namen. Am Bildschirm gemessen: jeder Text in jedem Bereich erreicht
dunkel den Kontrast von WCAG AA.

Drei Regeln, die daraus folgen:

- **Keine Farbe als Zahl** in `ui/` oder `app.css`. Was eine Zahl ist, bleibt im dunklen
  Schema hell. Auch Rückfallwerte (`var(--x, #fff)`) zählen dazu — siehe nächster Punkt.
- **Jedes `var(--…)` zeigt auf ein Token, das es gibt** (`styles/tokens.test.ts`). Ein Name,
  den es nicht gibt, fällt sonst nicht auf: mit Rückfallwert läuft er still auf diesen, ohne
  einen erbt das Element einfach, und ein kleiner Hinweistext steht in der Grösse seiner
  Umgebung.
- **Schrift auf einer Akzentfläche ist `--auf-akzent`**, nicht `#fff`: im Dunklen wird der
  Akzent hell, und Weiss darauf ist nicht mehr lesbar.

## Was im Konto steht, hat jemand belegt

Was noch kommt, ZEIGT die Übersicht; sie bucht es nicht. Eine geplante Zeile
lässt sich deshalb nicht „als bezahlt markieren": die Ist-Buchung daraus wäre eine Zahlung,
die niemand belegt hat — die Bank kennt sie nicht, ein Beleg existiert nicht, und beim
nächsten Abruf käme die echte Zeile zusätzlich dazu.

**Eine Ist-Buchung entsteht nur auf zwei Wegen: aus dem Abruf/Import oder von Hand.** Eine
Hochrechnung ist kein dritter.

**Der Typ `PlanRef`** identifiziert eine PROJIZIERTE Zeile (Kontoregister, Vorschau) und sonst nichts; er ist in `core/buchung/istbuchung.ts` definiert. Dass eine Buchung einen Plan-Posten belegt, lässt sich nicht speichern: die Spalten
dafür (`plan_quelle_id`, `plan_faelligkeit`) hat Migration 62 entfernt.

## Vom Handy her

Die Formen, ihre Schwellen und die Masse stehen in `neu/CLAUDE.md`. Was für jedes Stück gilt,
auch im Training und vor dem Tor:

- **Kein Raster ohne `min-width: 0`.** Ein Rasterkind wächst per Vorgabe mit seinem Inhalt; eine
  breite Tabelle zieht dann die ganze Seite auf.
- **44 px Trefferfläche** für alles, was ein Finger treffen muss (`--trefferflaeche`). Die
  Bausteine tragen sie selbst, als `min-height` (wo der Inhalt schmaler sein kann, auch
  `min-width`) am Ende von `app.css`; `trefferflaechen.test.ts` prüft die Liste. Trefferfläche ist
  nicht sichtbare Grösse: ein Kästchen ohne Text bleibt klein und trägt sie unsichtbar
  (`::after`). Keine Mindestbreite an Knöpfen mit Text: in einer Flex-Zeile ersetzt sie das
  `auto`, das einen Knopf nie schmaler werden lässt als seine Beschriftung.
- **Ein Eingabefeld unter 16 px lässt iOS Safari die Seite ZOOMEN**, sobald es den Fokus
  bekommt, und zurück zoomt sie nicht. Das gilt für das Feld, das den Fokus bekommt, nicht für
  seine Hülle.
- **Ränder über `env(safe-area-inset-*)`**, nicht als feste Zahl. Voraussetzung ist
  `viewport-fit=cover` in `index.html`; ohne die Angabe meldet `env()` überall Null.
- **Was nicht passt, bricht um oder wird kleiner, es läuft nicht seitlich hinaus.** Eine Tabelle
  nimmt deshalb die `DataTable`, die schmal auf zwei Spalten zusammenfällt.
- **Auskunft darf weichen, eine Handlung nicht.** Wo der Platz fehlt, bleibt der Knopf.

## Das Fenster muss schmal werden duerfen

`minWidth` in `src-tauri/tauri.conf.json` ist 360 (die schmalsten Telefone), die Hoehe 480.
Ein Wert oberhalb der Schwelle, unter der die Handyform gilt (`neu/bausteine/form.ts`), ist
nicht nur kosmetisch: sie liesse sich in der App **gar nicht ansehen**. **Eine App, die mobile first sein
soll und deren eigenes Fenster sich weigert, schmal zu werden, widerspricht sich** — und der
Widerspruch faellt niemandem auf, weil man das Fenster einfach nicht kleiner zieht.

Der Wert steckt im Bundle, nicht in der laufenden App: nach dem Aendern muss
`npm run tauri dev` einmal neu bauen.

## Drei Ränge für jeden Text neben einer Zahl

Schmal muss Text weichen, und „welcher" ist keine Geschmacksfrage. Das Kriterium ist, was
der Text TUT:

| Rang | er tut | schmal |
|---|---|---|
| **Einschränkung** | ändert, was die Zahl daneben bedeutet | bleibt offen stehen — nie hinter einem Deckel |
| **Erklärung** | hilft beim ersten Mal, ist beim zehnten Ballast | darf einklappen, hinter eine ausgeschriebene Frage |
| **Nacherzählung** | sagt, was man ohnehin sieht | weg — auf JEDER Breite |

Je ein Beispiel:

- **Einschränkung:** rechnete die Übersicht nur über die verfügbaren Konten, zeigte dasselbe
  Budget dort weniger Verbrauch als im Bereich Budgets, und der Untertitel müsste es sagen.
  Fällt so ein Satz weg, lügt die Zahl daneben — und zwar dort, wo man am flüchtigsten
  hinsieht. (Der bessere Weg, eine Einschränkung loszuwerden, ist, den Unterschied
  loszuwerden: die Übersicht rechnet über alle Konten.)
- **Nacherzählung:** ein Untertitel „Kontostände, gebuchte und voraussichtliche Buchungen je
  Konto" beschreibt genau das, was auf dem Bildschirm steht.

**Erklärung und Einschränkung stehen nie in EINEM Satzblock.** Sonst nimmt jedes Wegräumen der
Erklärung die Einschränkung mit, und die Zahl liest sich danach als Freigabe. Eingeklappt wird
nur Meta über den Inhalt, nie der Inhalt selbst, und auf dem Aufklapper steht die Frage
ausgeschrieben.

## Laden

**Verwandtes in EINEM Aufruf holen und zusammen setzen.** Gestaffelte `setState` lassen
abgeleitete Werte kurz gegen leere Listen rechnen, und das sieht aus wie ein Datenfehler.

**Eine Antwort trägt, was die Seite sofort zeigt; was sie erst auf eine Handlung zeigt, fragt
sie nach.** Wer einer Antwort ein Feld gibt, „damit die Oberfläche selbst weiterrechnen kann",
schickt im Server-Betrieb bei jedem Öffnen etwas über die Leitung, das oft nie aufgeht. In
`neu/` holt `useFrisch`, daneben `bausteine/useNachladen`: Ladezustand, die jüngste Frage
gewinnt, ein Fehler wird gemeldet.

**Eine Liste, die mit dem Bestand wächst, kommt seitenweise** (`bausteine/useSeitenweise`): der
Use-Case filtert über alle Zeilen und liefert einen Ausschnitt mit der Zahl aller Treffer. Eine
Suche über das Geladene fände nur, was zufällig schon da ist.

**Das Training fragt je Karte nach** (`application/klassifikator/trainingssichten.ts`): die
Zahlen über das Material, das Modell ohne Gewichte, die Läufe ohne Vorhersagen, Matrix und die
häufigsten Paare. Drei Dinge daran sind Entscheidung:

- **Die Wörter kommen seitenweise, sortiert am Ort der Daten** (`wortbestand`); die `DataTable`
  meldet nur die gewünschte Sortierung (`aufSortieren`).
- **Die Zeilen hinter einem Verwechslungspaar gehören zur Prüfung des jüngsten Trainings**, und
  die hält der Prozess, der trainiert hat, im Speicher. Gehört die Frage zu einem früheren
  (anderes Gerät, Neustart), kommt `training.pruefungVorbei` statt falscher Zeilen.
- **Der Abgleich schreibt den Plan, den die Vorschau zeigte, oder nichts.** Die Vorschau trägt
  eine Kennung über seinen Inhalt; stimmt sie beim Schreiben nicht mehr, kommt
  `abgleich.veraltet`.

Dass die Antworten dieselben sind wie eine Rechnung über den ganzen Bestand, prüfen
`src/adapters/analyseNachfragen.test.ts`, `src/adapters/vertraegeNachfragen.test.ts`,
`src/adapters/reviewNachfragen.test.ts`, `src/adapters/trainingNachfragen.test.ts` und
`src/adapters/schlankeSichten.test.ts`.

## Texte

Alle Texte über `t(…)` aus `src/i18n/i18n.ts`, de und en als zwei Blöcke. Schlüsselnamen
wiederholen sich über die Namensräume vielfach (`titel`, `suche`, `bearbeiten` …) — beim
Ändern **am NAMENSRAUM ankern, nie am blossen Schlüsseltext**, sonst trifft es den falschen
Bereich. `npm test` prüft de/en-Parität, Platzhalter und dass kein `t("…")` ins Leere zeigt —
nicht aber, ob ein Schlüssel im richtigen Namensraum liegt. Geprüft ist das nur an den
Modulgrenzen (`src/architektur.test.ts`): der Bereich Rücklagen und die Bausteine, die er
benutzt, zeigen keinen Schlüssel `budgets.…`.

## Tests für die Oberfläche

Erste Zeile `/** @vitest-environment jsdom */`, sonst laufen auch die Kern-Tests in jsdom.
`getDb` wird per `vi.mock("…/persistence/db")` auf einen `vi.hoisted`-Halter umgebogen (die
Datenbank ist je Test frisch, `vi.mock` läuft vor den Imports); `src/testwerkzeug/harness.tsx`
liefert `sqlLaden`, `frischeDb()`, `pluginApi()` und `rendere()`.

**Über `aria-label` greifen, nicht über die Rolle allein:** `getByRole("checkbox")` bricht,
sobald ein zweites Kästchen dazukommt. Derselbe Text steht oft mehrfach im DOM (Liste und
Kopfzeile derselben Seite) — dann `findAllByText`.
