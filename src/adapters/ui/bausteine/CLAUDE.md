# `bausteine/` — was mehrere Bereiche benutzen

Hier liegt, was nicht einem Bereich gehört: die Shell (`AppShell`, `Bereich`, `PageHead`, `Registerleiste` — die Reiter, die
`Bereich` und die Analyse teilen),
wiederkehrende Bedienteile (`Modal`, `IconButton`, `CategoryPicker`), die Farbregel der
Auswertung (`geldFarbe` — sie deckt seit 2026-09-13 nicht mehr nur Beträge ab, sondern auch
Kennzahlen und Flächen; Einzelheiten in `../CLAUDE.md` unter „Zahlen anzeigen") und der
Einstellungs-Kontext (`EinstellungenProvider`,
`einstellungenKontext`, Quelle von `useGeld`).

**Die Regel dafür ist messbar, nicht Geschmack:** Was aus **zwei oder mehr** Bereichen
benutzt wird, gehört hierher. Was nur ein Bereich braucht, bleibt in seinem Bereichsordner
— auch wenn es „allgemein" aussieht. Ein Baustein, den nur ein Screen benutzt, ist kein
Baustein, sondern ein Teil dieses Screens.

**Die Teile eines Bausteins liegen bei ihm**, auch wenn nur er sie benutzt: der
Buchungsdialog (`BuchungDetail`) samt `VertragsBlock`, `RuecklagenwahlBlock`,
`Optionsgruppe` und den übrigen Teilen. In `buchung/` zurückgelassen, hätten sie dort
weiter Verträge und Rücklagen gekannt, die über der Buchung liegen; Grund und Teileliste
in `../CLAUDE.md` unter „Der Buchungsdialog liegt in Teilen".

**Ein Baustein trägt keinen Bereich in einen anderen** (seit 2026-11-16). Was ein Bereich
nicht kennen darf (`CLAUDE.md` des Projekts, „Modulgrenzen"), darf auch kein Baustein, den er
benutzt: keinen Use-Case jenes Bereichs aufrufen, keinen Schlüssel aus seinem
Namensraum zeigen. Ein geteilter Baustein bekommt deshalb einen eigenen Namensraum —
`VerlaufChart` (bis dahin `BudgetVerlaufChart`) zeichnet für Budgets und Rücklagen und
holt seine Texte aus `verlaufChart.*`, nicht aus `budgets.*`. Geprüft wird, wer einen
Baustein DIREKT importiert (`src/architektur.test.ts`).

## Der Design-System-Teil

`Card`, `KPIStat`, `Pill`, `CoverageTrack`, `DataTable`, `Button`, `FormField` und der in
`Modal` aufgegangene `Dialog` stammen aus dem Design-System, das ausserhalb des Repos liegt.
Es ist eine **Vorlage, keine Vorgabe**: was hier liegt, gehört der App und darf geändert
werden. Wer aus dem Design-System nachzieht, holt sich einen Vorschlag, keine Wahrheit —
und prüft, was hier inzwischen weiterentwickelt wurde.

**Seit 2026-11-10 sind sie alle TypeScript** — vorher `.jsx` mit handgeschriebener
`.d.ts`, deren Inneres der Compiler nicht prüfte und deren Typen vom Code weglaufen
konnten, ohne dass etwas rot wurde. Wo Base UI ein Gegenstück hat, steht es darunter:
`Button` (`Button`), `Modal` (`Dialog`), `FormField` (`Field`, nur um ein natives Feld —
warum, steht im Kopf der Datei), `CoverageTrack` (`Meter`), die Seitensteuerung der
`DataTable` (`NumberField`). `Card`, `KPIStat` und `Pill` sind reines Aussehen; dafür hat
Base UI nichts.

**`CoverageTrack` zeichnet auf Wunsch, was zurückkam** (`zurueck`, seit 2026-12-04): ein
grünes Stück hinter der Füllung, in der Farbe des Rückflusses im `VerlaufChart`
(`flussFarbe`). Ohne die Angabe zeichnet er wie zuvor. Zwei Dinge daran: das Stück ist
Zeichnung und für eine Vorlesehilfe nicht da (ein `meter` meldet einen Wert), und der
Baustein bringt kein Wort dafür mit — den Betrag schreibt der Aufrufer als Text daneben,
aus seinem eigenen Namensraum.

**Das Stück ist immer zu sehen, auch im vollen und im überzogenen Balken.** Passen Füllung
und Stück nicht in die Länge, wechselt die Skala: die ganze Länge ist dann das
Ausgegebene (Stand netto plus Rückfluss) statt des Ziels, und beide teilen sie sich im
Verhältnis; die Marke wandert mit. Die Farbe der Füllung sagt weiter, ob netto überzogen
ist. Zuerst wurde das Stück am Ziel abgeschnitten — gerade der volle Balken, an dem man
nach einer Erstattung sucht, zeigte dann keine. Wer `over` erzwingt, gibt als `value`
trotzdem den wirklichen Stand mit und nicht nur „voll": an ihm bemisst sich der Anteil
des Stücks (so die Karte „Budgets" der Übersicht). Ohne `zurueck` rechnet der Balken
wie zuvor, auch über dem Ziel.

`VerlaufChart` zeigt dasselbe senkrecht: über dem Nettobalken eines Monats steht ein
grünes Stück in der Höhe des Rückflusses, mit einem Pixel Fuge wie im Kostenstapel der
Analyse, und die Skala fasst beide. Ein negativer Monat trägt keines — sein Balken wächst
grün nach unten und IST der Rückfluss. Die Legende nennt die Farbe
(`verlaufChart.legendeZurueck`), sobald ein Monat sie in einer der beiden Formen trägt.

**`VerlaufChart` ist am Handy bedienbar** (seit 2026-12-05, Muster der `LiquiditaetKurve`):
er misst seine Breite und zeichnet in echten Pixeln (Schrift `--fs-xs`; Rückfallwert
`VORGABE_BREITE` ohne Messung, etwa in jsdom). Antippen, Ziehen mit gedrücktem Finger bzw.
gedrückter Maustaste und die Pfeiltasten (Pos1/Ende) wählen einen Monat, dessen Angaben
als Zeile UNTER dem Diagramm stehen (`aria-live`, keine Blase); der `<title>` bleibt für
die Maus. **Die Auswahl ist eine:** gibt der Aufrufer `aktivIndex` vor (Budgets,
Rücklagen — sie zeigen darunter die Buchungen des Monats), gehört sie ihm und jede Wahl
geht über `onMonatClick`; ohne `aktivIndex` hält der Chart sie selbst. Die Maus über einem
Monat wählt nichts, weil ein Aufrufer darunter nachladen könnte. Die Messung der Breite
steht noch einmal in `analyse/LiquiditaetKurve.tsx`; ein dritter messender Chart wäre der
Anlass für einen gemeinsamen Hook.

`index.ts` bündelt diesen Block, damit ein Screen `from "../bausteine"` schreiben kann. Die
eigenen Bausteine daneben werden einzeln importiert.

## `Kaestchen` — ankreuzen, auf Base UI `Checkbox`

Seit 2026-11-10 der Ersatz für `<input type="checkbox">`, das an rund zwanzig Stellen mit
je eigener Hülle stand, mal mit `accentColor`, mal ohne — also in zwei Farben. Zwei Dinge,
die man beim Benutzen wissen muss:

- **Der Name.** Mit Text als `children` steht es in einem `<label>`, und der Text ist der
  Name; ohne Text ist `label` Pflicht. Stehen beide da, gilt `label` — und dafür braucht
  es einen Umweg: Base UI verweist per `aria-labelledby` auf das GANZE Label, und das
  gewinnt gegen `aria-label`. Das Kästchen bekäme sonst den ganzen Absatz daneben als
  Namen (so geschehen bei den Schaltern in den Einstellungen, bis der Umweg stand).
- **`oben`** für Text über mehrere Zeilen: das Kästchen steht dann neben der ersten Zeile
  und nicht neben der Mitte.

## `Zeilenauswahl` — eine Wahl in einer Tabellenzeile

Ein Formularfeld ist für FORMULARE gebaut: volle Breite, grosse Innenabstände, eigene
Zeile. In einer Tabellenzelle sprengt es die Zeilenhöhe und erzwingt eine Spaltenbreite,
die der Inhalt nicht braucht. `Zeilenauswahl` ist so gross wie eine `Pill` daneben und
gehört dorthin, wo eine Zeile eine kleine Entscheidung trägt.

**Schmal ist sie grösser** (seit 2026-11-22): 16 px Schrift und 44 px Höhe, wie jedes
Feld dort — ein natives `select` unter 16 px lässt iOS beim Antippen zoomen, und eine Pille
trifft kein Finger. Deshalb steht ihr Aussehen in `app.css` (`.zeilenauswahl`) und nicht
mehr inline: ein Inline-Stil kennt keine Breite.

Das Gegenstück im Formular ist heute `Auswahl` (siehe unten) und war früher
`<select className="field">`; an der Aufgabenteilung ändert das nichts.

Sie ist bewusst **keine Pill-Variante**: eine Pille ist ein Etikett und sagt, was etwas
IST. Hier wird gewählt, und das muss man ihr ansehen — Rahmen, Zeiger, Auswahlpfeil. Wer
sie „Pille" nennt, baut sie früher oder später auch wie eine und verliert die Auswahl.

Zwei Dinge, die der Typ erzwingt, weil sie sonst verlorengehen:

- **`label` ist Pflicht.** In einer Tabelle steht die Beschriftung in der Kopfzeile und
  nicht am Feld; ohne den Namen meldet eine Vorlesehilfe nur „Auswahl", und die Spalte ist
  für sie verloren.
- **Gesperrtes bleibt sichtbar** (`gesperrt`, nicht weglassen). Eine Möglichkeit, die es
  gerade nicht gibt, verschwindet sonst stumm — und dann steht in der Datenbank etwas
  anderes als auf dem Bildschirm.

## `Auswahl` — die Wahl aus einer Liste

Der Ersatz für `<select className="field">` in FORMULAREN, gebaut auf Base UI
(`@base-ui/react`) — der einzigen UI-Bibliothek im Projekt.

**Warum überhaupt eine Bibliothek**, wo hier sonst alles selbst geschrieben ist: ein
natives `<select>` öffnet die Liste des Betriebssystems, und die folgt nicht dem Design der
App — andere Schrift, andere Abstände, andere Farben, je Plattform anders. In einer
Oberfläche, in der alles andere aus denselben Tokens kommt, ist genau das der sichtbare
Bruch.

**Warum nicht selbst gebaut.** Ein Auswahlfeld ist eine der undankbarsten Komponenten
überhaupt: Tastaturbedienung samt Tippsuche, ARIA zwischen Knopf und Liste, Fokusfalle,
Schliessen bei Klick daneben, Positionierung am Fensterrand. Wer das selbst schreibt, hat
am Ende eine Komponente, die mit der Maus gut aussieht und mit der Tastatur nicht
funktioniert. Base UI liefert diese Mechanik und **kein Aussehen** — das steht in
`app.css` und kommt aus denselben Tokens wie der Rest.

Zwei Dinge, die man wissen muss:

- **`items` ist nicht optional.** Ohne die Zuordnung Wert → Text zeigt der geschlossene
  Knopf den WERT an, und der ist bei uns fast überall eine UUID.
- **Die Optionen kommen als Liste, nicht als Kinder.** An den meisten Stellen entstanden
  die `<option>` ohnehin aus einem `map` über Konten, Kategorien oder Verträge — eine
  Liste hereinzureichen ist dort weniger Code als vorher, nicht mehr. **Gruppen** gehen
  über dieselbe Liste (seit 2026-11-22): `gruppe` an der Option, aufeinander folgende mit
  derselben Überschrift stehen in einem Base-UI-`Select.Group`. Zuerst gebraucht im
  `RuecklagenwahlBlock` (an der Kategorie / andere Rücklagen).

**Nicht verwechseln mit `Zeilenauswahl`.** Die ist für eine kleine Entscheidung IN einer
Tabellenzeile und so gross wie eine Pille daneben; `Auswahl` ist das Formularfeld über die
volle Breite. Die Unterscheidung ist dieselbe wie vorher zwischen `Zeilenauswahl` und
`select.field`.

**Der Bestand ist gewandert.** Seit 2026-08-25 steht in `ui/` kein natives `<select>`
mehr — ausser dem einen in `Zeilenauswahl`, und das ist eine Entscheidung: dort ist das
Feld so gross wie eine Pille daneben, und eine eigene Liste im Portal wäre für drei
Einträge in einer Tabellenzeile Aufwand ohne Gegenwert.

## `Modal` — der Dialog, auf Base UI `Dialog`

**Seit 2026-11-10 liegt Base UI darunter**, und `Dialog.jsx` aus der Vorlage ist darin
aufgegangen (es hatte keinen anderen Nutzer). Der Eigenbau davor hatte Escape, Klick
daneben und ein Portal — und sonst nichts, was einen Dialog mit der Tastatur benutzbar
macht. Jetzt dazu: Fokus beim Öffnen IM Dialog, Tabulatortaste bleibt darin, Fokus beim
Schliessen zurück an den Auslöser, Seite dahinter gesperrt, Name über den Titel, ein
benannter Schliessknopf statt eines blossen „✕". Das „+" im Kopf ist weg — es stand auch
beim Bearbeiten da.

**Der Layer hängt per Portal am `document.body`.** Ein Modal wird dort gerendert, wo es
aufgeht — seit die Kategorie in der Auszugszeile wählbar ist, also mitten in einer
Tabellenzelle. Steht über ihm irgendwo eine `opacity` (der Auszug dämpft damit Zeilen,
deren Buchungstag noch vor uns liegt), erbt ein `position: fixed`-Kind sie: der Dialog
erscheint durchscheinend, liegt im Stapel der Zeile statt über der Seite, und der Scrim
deckt nur die Tabelle ab. Das Portal von Base UI nimmt ihn aus dem Baum, wie vorher das
eigene.

**Escape schliesst nur den OBERSTEN Dialog** — den auslösenden nie. Der Eigenbau brauchte
dafür einen Stapel offener Nummern (und scheiterte zuerst daran, dass React die Effekte
von innen nach aussen ausführt). Base UI kennt verschachtelte Dialoge selbst — **unter
einer Bedingung: der innere wird IM äusseren gerendert**, im React-Baum, nicht daneben.
So entsteht die Verschachtelung in der App ohnehin (Buchungsdialog → Kategorie-Picker).
Und Base UI **verbraucht** die Taste (`preventDefault`); erst damit stimmt, worauf die
Schublade in `AppShell` sich verlässt — der Eigenbau las `defaultPrevented` nur und setzte
es nie, eine Escape schloss Dialog und Schublade zugleich.

**Wohin der Fokus beim Öffnen geht, entscheidet `Modal`, nicht Base UI.** Base UI nimmt
das erste fokussierbare Element — bei uns der Schliessknopf im Kopf. Wer einen Dialog
öffnet, um etwas einzutragen, landete auf „schliessen". `Modal` nimmt deshalb, in dieser
Reihenfolge: das Feld mit `data-erstes-feld` (und beschreibbar); sonst das erste **Feld zum Schreiben** im INHALT
(`input` für Text oder Zahl, `textarea` — nicht gesperrt, nicht nur lesbar, nicht
versteckt); sonst das erste Ziel im Inhalt; und erst wenn dort keins ist, den Standard.
Das Feld steht vor dem ersten Ziel, weil vorn oft ein Knopf sitzt (eine `Auswahl`, ein
`Umschalter`, eine `Optionsgruppe`) — dann stand der Zeiger beim Öffnen in keinem Feld,
obwohl es eines gab.

**Steht das gemeinte Feld nicht vorn, sagt der Dialog es mit `data-erstes-feld`.** Der
häufige Fall: ein vorbelegtes Datum vor dem Betrag (Umbuchung, Kontostand festhalten,
Rücklage ausbuchen, der Buchungsdialog). `Modal` rät nicht, welches Feld gemeint ist; wer
einen Dialog baut, in dem das erste Feld schon ausgefüllt dasteht, setzt die Angabe. Ein
gesperrtes Feld mit der Angabe zählt nicht, dann gilt wieder die Reihenfolge oben.

**Nicht `autoFocus`, und das ist der Grund für das Attribut (seit 2026-12-05):** React
fokussiert ein `autoFocus`-Feld beim Einhängen, also vor jeder Regel in `Modal`, und die
Entscheidung „Tastatur ja oder nein" liesse sich nur an jeder der Stellen einzeln
bedingen. Mit `data-erstes-feld` sagt das Feld nur, WAS gemeint ist, und `Modal` entscheidet
an einer Stelle, OB fokussiert wird. Eine Ausnahme bleibt: das Zahlenfeld „eigener
Zeitraum" im `AbrufDialog` entsteht erst nach einer Wahl im schon offenen Dialog — dort
ist die Tastatur die Antwort auf das Antippen, kein Aufspringen beim Öffnen.

**Mit dem Finger geht der Fokus auf den Dialog selbst** (`useTouch`, Abfrage
`(hover: none) and (pointer: coarse)`). Ein fokussiertes Schreibfeld lässt die
Bildschirmtastatur aufspringen und verdeckt den Inhalt — beim `CategoryPicker` die Liste,
aus der man antippen will. Tastatur und Vorlesehilfe bleiben im Dialog (Escape schliesst,
Tab geht hinein). Entschieden wird an der Bedienart und **nicht** an der Breite
(`useSchmal`): ein schmales Fenster am Rechner hat eine Tastatur, ein Tablet ein breites
Fenster ohne. Ohne `matchMedia` (jsdom) gilt „kein Touch", wie bei `useSchmal`; Tests
stellen die Abfrage selbst (`Modal.test.tsx`).

**Enter in einem Eingabefeld löst die Hauptaktion aus** (seit 2026-12-01) — einmal hier,
nicht an jedem Feld. Die Dialoge sind kein `<form>`, das Absenden per Enter gibt es also
nicht geschenkt, und einzeln nachgerüstet fehlte es an fast allen. Was „Hauptaktion"
heisst, liest `Modal` am Aufbau ab: **der EINE `variant="primary"`-Knopf im `footer`**,
ersatzweise im Inhalt. Daraus folgt für jeden Dialog, der etwas speichert:

- **Genau ein `primary`, und er steht im `footer`.** Bei zweien rät `Modal` nicht und tut
  nichts; ist er gesperrt (`disabled`, `laeuft`), geht es auch mit Enter nicht.
- **Nur aus einem Feld, in dem Enter sonst nichts tut.** Nicht aus einem `textarea`
  (Zeilenumbruch), nicht von einem Knopf (Enter drückt ihn — auch „Abbrechen"), nicht aus
  einem Feld mit eigener Rolle (`combobox`) oder offener Liste.
- **Wer Enter selbst verbraucht, behält sie** (`preventDefault`): die Suche im
  `CategoryPicker`, ein Feld mit `beiEnter`. Ein Feld, das bei Enter nur ÜBERNIMMT und
  den Dialog danach speichern lassen will, verbraucht sie deshalb gerade NICHT — so das
  `Datumsfeld`.
- **Ausgelöst wird nach dem Ereignis, als Klick auf den Knopf.** Bis dahin hat ein Feld
  wie das `Datumsfeld` seinen Wert im State, und der Klick trifft den Handler, der ihn
  kennt. Im selben Ereignis geklickt, speicherte der Dialog den Stand von vor dem Tippen.
- **Nur aus dem eigenen Kasten.** Ein Dialog, der aus diesem aufgeht, hängt im Portal,
  aber seine Tasten kommen über den Komponentenbaum hier an (unten, „Ereignisse aus
  einem Portal").

**Ereignisse aus einem Portal kommen im KOMPONENTENBAUM an, nicht im Dokument.** Das Portal
nimmt den Dialog aus dem DOM seiner Tabellenzelle — für React bleibt er ihr Kind, und ein
Klick oder eine Taste darin erreicht jeden Handler darüber. Zweimal war das ein Fehler,
beide Male mit dem Kategorie-Wähler: die klickbare Auszugszeile hielt den Klick auf eine
Kategorie für ihren eigenen und öffnete die Buchung, und ein äusserer Dialog hätte die
Enter aus der Suche als sein Speichern gelesen. Wer oberhalb einer Stelle, an der ein
Dialog aufgehen kann, auf Klick oder Taste hört, prüft deshalb, ob das Ziel in seinem
eigenen DOM liegt — für Tabellenzeilen steht das in `zeilenklick.ts`, für den Dialog in
`Modal` selbst.

**`warnung` macht ihn zum `AlertDialog`** — für Rückfragen vor etwas, das nicht
zurückgeht (`Loeschfrage`). Die Vorlesehilfe meldet eine Warnung, und ein Klick NEBEN
den Kasten schliesst ihn nicht: ein Fehlklick soll die Frage nicht still verwerfen.

Geprüft in `Modal.test.tsx` — die Verschachtelung an einem verschachtelten Aufbau, weil
ein einzelner Dialog auf leerer Seite sich in jedem Fall richtig verhält, und der Fokus
mit einer Pause nach jedem Tab: Base UI fängt ihn über Wächter am Rand ab und leitet ihn
einen Tick später zurück.

**Schwebende Ebenen ausserhalb des Modals** (Auswahlliste, Kalenderblatt) hängen ebenfalls
am body, tragen aber von sich aus keinen z-Index — und ein Modal-Layer trägt 50, gewinnt
also gegen jedes `z-index: auto`, egal wie weit hinten es im Dokument steht. Deshalb setzt
`app.css` (Abschnitt „Schwebende Ebenen") einen Wert am **Positioner**; am Popup darin
wirkte er nicht, weil nur ein positioniertes Element einen z-Index annimmt.

## `Buchungsliste` — dieselben Buchungen sehen überall gleich aus

Bis 2026-11-12 zeigten Übersicht, Budget-Verlauf und Analyse dieselben Buchungen mit
verschiedenen Spalten, Namen und Vorzeichen: zwei Komponenten, zwei Zeilentypen, zwei
Namensregeln. Der Umbau vom 09.11. hatte nur die Fläche vereinheitlicht. Jetzt gibt es
EINE Zeile (`Buchungszeile`, `application/buchung/buchungszeile.ts`) und EINE Liste
darauf, mit festen Spalten: Datum · Buchung (mit Vertragspille) · Kategorie ·
Verwendungszweck · Konto · Betrag mit Vorzeichen.

Drei Dinge, die man wissen muss:

- **Eine Spalte, die nichts unterscheidet, fällt weg** — die Kategorie unter einer
  Kategorie, das Konto, wenn alle Zeilen vom selben kommen. Entschieden wird das am
  INHALT, nicht per Schalter am Aufrufer; ein Schalter je Stelle wäre der Weg zurück zu
  drei Fassungen.
- **Der Betrag hat ein Vorzeichen, auch unter einem Budget.** Ein `Verbrauchsposten`
  zählt „positiv heisst verbraucht"; die Liste dreht das um (`budgetzeilenImMonat`), damit
  eine Ausgabe dort aussieht wie überall sonst.
- **Monatskarten und Kontoauszug bleiben eigene Formen**: dort stehen auch geplante
  Posten ohne Buchung, bzw. eine Arbeitsliste mit Saldo und Bearbeiten. Den NAMEN teilt
  der Kontoauszug trotzdem (`buchungsname`).

**`zeilen` darf `null` sein: sie werden gerade geholt** (seit 2026-12-06). Übersicht,
Budgets und Rücklagen fragen die Buchungen eines Monats nach (`useNachladen`, unten), und
bis die Antwort da ist, sagt die Liste das (`buchungsliste.laedt`) statt „Keine Buchungen."
— eine leere Liste läse sich als Auskunft. Die Summe steht erst mit den Zeilen da.

**Statt `zeilen` ein `ausschnitt`, wenn der Use-Case begrenzt** (seit 2026-12-07, die
Analyse): höchstens `BUCHUNGSLISTE_HOECHSTENS` Zeilen, dazu die Zahl aller Treffer und ihre
Summe (`Buchungsausschnitt`). „n mehr" und die Summenzeile gelten dann für alle, nicht für
die gezeigten; welche Spalte etwas unterscheidet, entscheiden die gezeigten. Die Grenze
gilt in beiden Formen — ob die Zeilen ganz kommen oder begrenzt, sieht man der Liste nicht
an.

## `useNachladen` — holen, wenn es gezeigt wird

Seit 2026-12-06 liefern `uebersicht`, `budgetbereich` und `ruecklagen` nur, was sofort zu
sehen ist; den Verlauf eines Budgets, die Buchungen eines Monats, die Abschlussvorschau und
die Auswahlen der Rücklagen fragt die Oberfläche bei Bedarf über eigene Aufrufe nach (Grund
in `../CLAUDE.md`, „Laden"). Drei Bereiche brauchen dafür dasselbe, deshalb ein Baustein:

- **Ladezustand:** `laedt` wahr und `wert` `null`, solange die Antwort fehlt.
- **Die jüngste Frage gewinnt.** Ändert sich eine Abhängigkeit, wird die Antwort der
  vorigen Frage verworfen — wer zweimal schnell den Monat wechselt, sieht nie den ersten.
- **Ein Fehler wird gemeldet** (`fehlerMelden`) und lässt `laedt` fallen; ein „lädt", das
  stehen bleibt, wäre eine stille Störung.

Seit 2026-12-07 holt auch der Buchungsdialog damit nach: die Gegenseiten einer Umbuchung
(`useGegenbeinwahl`, `ZurUmbuchungModal`), wenn er die Wahl zeigt. Seine eigene Frage nach
der Zeile stellt er von Hand, weil zwischen zwei Antworten die Auswahlen der vorigen stehen
bleiben sollen (`BuchungDetail`, Grund in `../CLAUDE.md`, „Der Buchungsdialog liegt in
Teilen").

`laden` ist `null`, solange nichts zu holen ist. In die Abhängigkeiten gehört neben der
Frage der Stand des Bildschirms, der sich nach jedem Neuladen ändert (die Sicht selbst):
sonst zeigt ein offener Verlauf nach einer geänderten Buchung den alten Stand.

**`behalten`** (seit 2026-12-07, die Analyse) lässt die alte Antwort stehen, bis die neue da
ist; `laedt` ist dazwischen wahr. Richtig ist das, wo eine neue Frage dieselbe Sache anders
zeigt (ein anderer Zeitraum desselben Registers). Falsch ist es, wo sie eine ANDERE Sache
meint (ein anderes Budget, eine andere Kategorie) — dort stünden kurz die Zahlen der vorigen
unter dem neuen Namen. Wer beides braucht, gibt der Komponente einen `key` je Sache, wie
die Buchungen unter einer Kategorie der Analyse. Geprüft in `useNachladen.test.tsx`.

## `useSeitenweise` und `WeitereLaden` — eine Liste Seite für Seite

Seit 2026-12-07 liefern der Kontoauszug (`kontoauszug`) und die Herkunft der Zeilen eines
Kontos (`herkunftszeilen`, `herkunftslaeufe`) einen Ausschnitt, gefiltert am Ort der Daten
(Grund in `../CLAUDE.md`, „Laden"), ebenso die Zahlungen und Kandidaten eines Vertrags
(`vertragszahlungen`, `zuordnungsvorschlaege`) und die Review-Inbox samt ihrem Rückweg
(`inbox`, `weggelegte`). Mehrere Bereiche brauchen dafür dasselbe,
deshalb ein Baustein, und der Knopf darunter ein zweiter:

- **Schlüssel und Filter sind zwei Arten von Wechsel.** Wechselt der Schlüssel (ein
  anderes Konto), ist die alte Liste weg, bis die neue da ist — sonst stünden Stand und
  Zeilen des vorigen Kontos unter dem Namen des neuen. Ändert sich nur der Filter, bleiben
  die alten Zeilen stehen, bis die neuen kommen, damit die Tabelle beim Tippen nicht
  flackert. Beide Male beginnt die Liste bei der ersten Seite.
- **„Weitere laden" hängt an**, ab der Zahl der geladenen Zeilen. Die Seitenwahl zählt
  Positionen (`application/seitenwahl.ts`): schreibt zwischen zwei Seiten jemand etwas
  dazu, verschiebt sich die Grenze um diese Zeile; `zeilenId` lässt eine Zeile weg, die so
  zweimal käme.
- **`neuLaden` holt so viele Zeilen, wie geladen sind**, in einem Aufruf — nach einer
  Änderung bleibt die Liste, wo man war.
- **`abgleichen` fragt einzelne Zeilen nach und setzt sie an ihre Stelle** (seit Leitung 11,
  braucht `zeilenId`), ohne neu zu laden. Der Aufrufer reicht die Kennungen und die Frage
  herein (beim Kontoauszug `kontoauszugzeilen` mit seinem Filter); die Antwort nennt die
  Zeilen, die zum Filter passen, mit ihrer Stelle unter den Treffern, und den Kopf. Was
  zurückkommt, ersetzt die geladene Fassung, eine gefragte Zeile, die fehlt, fällt heraus,
  der Kopf ersetzt dieselben Felder des Stands. Ob eine Zeile passt, sagt die Antwort; der
  Baustein rechnet nichts nach. Ganz neu lädt er nur, wenn eine Zeile NEU in den Filter kam
  und in den geladenen Teil gehört (einsortieren hiesse, die Reihenfolge selbst zu kennen),
  wenn gerade eine Seite läuft (eine ältere Antwort zu flicken, hiesse raten) oder wenn die
  Liste nicht mehr da ist. Zwei Abgleiche laufen nacheinander, damit die spätere Antwort
  nicht von der früheren überschrieben wird. Bis Leitung 11 hiess das `ersetzen`, ohne Filter
  und ohne Kopf — es taugte nur für den Prüf-Marker, der nichts ändert, wonach gefiltert wird.
- **Die jüngste Frage gewinnt, ein Fehler wird gemeldet**, wie bei `useNachladen`.
- **`WeitereLaden` steht nur da, wenn es mehr gibt**, mit „n von m geladen" daneben: wer
  sonst ans Ende scrollt, hielte die letzte Zeile für die älteste. Eigener Namensraum
  (`weitereLaden.*`), weil zwei Bereiche ihn zeigen.

## `aenderungen.ts` — hören, was ein Schreibaufruf geändert hat

`useAenderung` meldet einen Bildschirm für die Änderungsmeldungen an
(`application/aenderungsmeldung.ts`), die die Tür nach jedem gelungenen Schreibaufruf
verteilt (`dienstzugang.ts`, `beiAenderung`) — lokal wie über die Leitung derselbe Weg. Ein
Baustein, weil jeder Bildschirm, der gezielt nachladen will, dieselbe Anmeldung braucht, und
weil es genau EINE Stelle geben soll, an der die Oberfläche Meldungen empfängt. **Heute
benutzt ihn nur der Kontoauszug** — eine Ausnahme von der gemessenen Regel oben, bewusst:
läge der Empfänger in `kontoauszug/`, baute sich der zweite Bildschirm, der gezielt
nachlädt, einen zweiten, und die Tür verteilte an zwei Stellen. Die Ausnahme fällt weg,
sobald ein zweiter Bereich zuhört.

**Er speichert nichts**: keine Meldung, keine Antwort, kein Ergebnis eines anderen
Bildschirms. Die Entscheidung des Eigentümers für das Fenster („kein Bestand auf dem Gerät,
kein Abgleich") gilt auch für den Arbeitsspeicher: ein Zwischenspeicher, den Meldungen
pflegen, wäre ein Abgleich im Kleinen. Ein Bildschirm, der nicht offen ist, verpasst die
Meldung und lädt beim Öffnen ohnehin frisch.

## `Aufklapptabelle` und `Klappblock` — zwei Arten aufzuklappen

**`Aufklapptabelle`** ist die Liste unter einer Tabellenzeile: getönte Fläche, Kopf, der
beim Scrollen stehen bleibt, klickbare Zeilen, optionaler Fuss. Benutzt wird sie über
**`Buchungsliste`** — unter einem Budget (Übersicht, Budgets) und unter einer Kategorie
(Analyse).
`Aufklappflaeche` ist nur die Fläche — für Inhalt, der mit den Spalten der Zeile darüber
fluchten muss und deshalb kein eigenes Raster haben darf (die Monatskarten).

Bis 2026-11-09 gab es davon drei Fassungen mit drei Polsterungen, Zeilenhöhen und Köpfen.
**Eine neue Stelle, die etwas unter einer Zeile aufklappt, nimmt eine der beiden** und
erweitert sie bei Bedarf.

Die Zeile ist ein `tr` und kann kein Knopf sein. Klickbar trägt sie deshalb
`role="button"`, `tabIndex` und reagiert auf Enter und Leertaste — ohne das wäre sie für
jeden, der nicht mit der Maus arbeitet, gar nicht da.

**`Umschalter`** (Base UI `ToggleGroup`) ist die Leiste „Alle · Ausgaben · Einnahmen" oder
„Fluss · Saldo · Tabelle": genau einer gedrückt, EIN Halt für die Tabulatortaste,
Pfeiltasten dazwischen. Bis 2026-11-10 stand sie viermal von Hand da, in zwei Formen.
Nicht verwechseln mit `Registerleiste`: die wechselt, WAS gezeigt wird; ein Umschalter
zeigt dieselben Daten anders und steht in der Karte, die er einstellt.

**`Klappblock`** ist ein Abschnitt in einem Dialog: Trennlinie, Titel mit ▸/▾, Inhalt.
Gesteuert von aussen (`offen`, `onUmschalten`), weil ein Block beim ersten Aufklappen
nachladen können muss. Benutzt von Herkunft, Journal und Merkmalen im Buchungsdialog.

**`SchmalKlappblock`** ist derselbe `Klappblock` auf der Seite, und nur schmal (seit
2026-11-22, Buchungen und Rücklagen): breit stehen seine Kinder einfach da, schmal hinter
einer Zeile mit der Überschrift der Karte darin. Er hält den Zustand selbst, weil dort
nichts beim ersten Öffnen nachlädt. Kein zweiter Mechanismus: Titel, ▸/▾, Base UI und die
44 px des Knopfs (`.btn`) kommen aus `Klappblock`; auf der Seite steht die Zeile über die
ganze Breite und in der Farbe des Fliesstexts (`.screen > .abschnitt` in `app.css`). Der
Inhalt steht NEBEN der Zeile und nicht in einer Karte — was einklappt, sind selbst Karten.
Eine Karte, die leer `null` liefert, braucht die Bedingung davor auch beim Aufrufer: sonst
stünde schmal eine Zeile da, hinter der nichts aufgeht.

## Aufklappbereiche: zehn Zeilen breit, fünf Zeilen schmal

`aufklappen.ts` hält die beiden Zahlen und sonst nichts. Sie stehen in ZEILEN und nicht in
Pixeln: ein Deckel soll „hier ist mehr, als hineinpasst" sagen, und das liest man an
angeschnittenen Zeilen ab. Die Höhe einer Zeile weiss nur die Stelle, die sie zeichnet —
sie kommt von dort, die Anzahl von hier.

Zwei Zahlen, weil es zwei Breiten gibt: eine Tabelle über die volle Kartenbreite verträgt
zehn Zeilen, eine Liste in einer halb so breiten Karte steht neben einer zweiten, die
dabei mitwächst. Die Grenze folgt der Breite, nicht der Art des Inhalts.

Eine Falle: **ein Deckel gilt nicht, solange etwas DARIN aufgeklappt ist.** Sonst läge eine
Buchungstabelle in einem Rahmen von fünf Zeilen Höhe — ein Scrollbereich im Scrollbereich,
und der äussere frisst die Hälfte des inneren. So gelöst in `AnalyseScreen/GruppenSektion`.

## `CategoryPicker` — die Kategorie, in zwei Grössen

Ein Knopf, der ein Such-Modal mit dem gruppierten Kategoriebaum öffnet. `kompakt` ändert
NUR den Knopf: im Formular ein Feld über die volle Breite, in einer Tabellenzeile ein
kleines Etikett in der Grösse einer `Zeilenauswahl`. Das Modal bleibt dasselbe.

**Nicht durch eine `Zeilenauswahl` ersetzen**, auch wenn es in der Zeile danach aussieht:
die ist für eine Handvoll fester Werte gebaut. Ein Kategoriebaum braucht Gruppierung und
Suche, und die flach in eine Liste zu kippen war genau das, woran die native Fassung
gescheitert ist.

Er steht in der Kategoriespalte des Kontoauszugs, und das ist kein Beiwerk: die Kategorie
ist die Angabe, die nach einem Import am häufigsten nicht stimmt. Eine Spalte, die sie nur
ANZEIGT, schickt für jede Korrektur durch den Dialog.

**Getippt wird gesucht, mit den Pfeiltasten gewählt, mit Enter übernommen.** Der Fokus
bleibt dabei im Suchfeld — sonst könnte man nach dem ersten Pfeildruck nicht weitersuchen;
die Markierung ist deshalb nur eine Einfärbung (`data-markiert`).

Zwei Entscheidungen dazu, die man kennen muss:

- **Die Zeilen bleiben gewöhnliche `button`.** Eine `listbox` mit `option`-Zeilen wäre die
  lehrbuchgetreue Form und hätte den Weg genommen, der schon da ist: Knöpfe stehen in der
  Tab-Reihenfolge, wer nicht mit der Maus arbeitet, kommt seit jeher per Tab und Enter
  durch die Liste. Die Pfeiltasten sind ein ZUSATZ für den, der ohnehin tippt.
- **Beim Suchen markiert der erste TREFFER**, nicht die erste sichtbare Zeile. Eine Gruppe
  steht auch dann da, wenn nur eines ihrer Kinder passt — sie ist sichtbar, aber nicht
  gemeint. Dafür trägt die flache Navigationsliste je Zeile ein `treffer`-Merkmal.

## `Datumsfeld` — ein Datum eingeben oder aussuchen

Der Ersatz für `<input type="date">`. Der Wert ist immer ISO (`yyyy-mm-dd`) oder leer;
angezeigt und gelesen wird in der Sprache des Nutzers.

**Es ist eine EINGABE mit Kalenderknopf, kein blosser Knopf.** Der erste Entwurf war
letzteres — schöner anzusehen und im Gebrauch ein Rückschritt: wer ein Datum kennt, tippt
es schneller, als er es im Kalender sucht, und das native Feld konnte das. Aufgefallen ist
es daran, dass ein bestehender Screen-Test das Datum eintippte und rot wurde. Der Test
hatte recht.

**Warum hier selbst gebaut, wo `Auswahl` eine Bibliothek benutzt:** Base UI hat keinen
Datepicker (nachgesehen, nicht vermutet). Das wiegt weniger schwer, als es klingt — die
schwierige Hälfte eines Auswahlfeldes ist die Combobox-Semantik. Ein Kalender ist ein
`role="grid"` mit einem Fokuspunkt, den die Pfeiltasten bewegen, und das ist eine kleine,
klare Konvention. Positionierung, Schliessen bei Klick daneben und Fokusrückgabe kommen
trotzdem aus Base UIs Popover und werden nicht nachgebaut.

Vier Dinge, die man beim Anfassen wissen muss:

- **Die Reihenfolge von Tag und Monat kommt aus `Intl`**, nicht aus einer Annahme. `05.03.`
  und `03/05/` sind dieselben Ziffern mit anderer Bedeutung; eine feste Reihenfolge baut je
  nach Sprache still das falsche Datum.
- **ISO wird immer erkannt**, unabhängig von der Sprache — so steht es in der Datenbank,
  und wer es eintippt, meint es auch so.
- **Übernommen wird beim Verlassen und bei Enter**, nicht bei jedem Anschlag. Während
  „05.0" getippt ist, gibt es noch kein Datum.
  Enter wird dabei NICHT verbraucht: in einem Dialog speichert sie danach (`Modal`
  oben), mit dem übernommenen Datum.
- **Unlesbares ändert den Wert nicht**, das Feld springt zurück. Eine halb getippte Eingabe
  darf nicht als Datum durchgehen.

## `Zeilenlink` — der Bezeichner, der weiterführt

`DataTable` kann per `onRowClick` die ganze Zeile klickbar machen, und **das sieht man ihr
nicht an**: der Cursor wechselt, sonst nichts. Wer eine Tabelle vor sich hat, probiert
nicht jede Zeile durch — er sieht keine Möglichkeit und geht davon aus, dass es keine gibt.
Genau so ist die Verwaltung lange dagesessen, vier Register voller Tabellen, in denen
nichts zu klicken schien.

Ein Link im Bezeichner zeigt sich dagegen selbst an. Er ist die kleinere Trefferfläche und
trotzdem der bessere Weg, weil man ihn überhaupt findet.

**Wohin er führt: nach UNTEN, nicht woandershin.** Der Klick klappt das Gewählte unter der
Tabelle auf — derselbe Aufbau wie im Kontoauszug, wo unter der Kontenliste das gewählte
Konto steht. Ein Sprung in ein anderes Register ist schneller gebaut und im Gebrauch
schlechter: man verliert die Zeile aus den Augen, von der man ausgegangen ist, und muss
zurück, um die nächste anzusehen. Der zweite Klick auf denselben Bezeichner klappt wieder
zu.

**Nicht verwechseln mit `Button variant="link"`** (früher die Klasse `.linkbtn`). Der ist
für das Gegenteil da: eine gedämpfte NEBENAKTION in einer Zeile („Profil ansehen"), die sich
zurückhalten soll. `Zeilenlink` ist der Weg weiter und muss sich zeigen — Akzentfarbe,
Unterstrich.

**Es ist ein `button`, kein `a`:** innerhalb der App wird nicht navigiert, sondern ein
Register gewechselt. Es gibt keine Adresse zum Kopieren. Ein `a` ohne `href` wäre für eine
Vorlesehilfe gar nichts, eines mit `href="#"` ein Versprechen, das die App nicht hält.

**`titel` ist Pflicht** und ein ganzer Satz. „Girokonto" allein sagt einer Vorlesehilfe
nicht, dass hier etwas passiert, und dem Sehenden nicht, was.

## `useSchmal` — die einzige Layout-Frage in JavaScript

Sonst gilt: die Fensterbreite ist eine Frage, die CSS selbst beantwortet, und in `app.css`
steht die schmale Form ohne Abfrage da. Das reicht, solange sich nur das AUSSEHEN ändert.

**Benutzt wird es von `DataTable`, `SchmalKlappblock` und den Bereichen Übersicht,
Buchungen und Rücklagen.** Der `Dialog`
hing bis 2026-11-10 auch daran und zeichnete seine schmale Form über Inline-Stile — obwohl
sich dort nur das Aussehen ändert. Er steht jetzt in CSS. Ein Screen, der schmal nur
anders AUSSIEHT, tut das in `app.css`. Die Übersicht (seit 2026-11-22) ändert schmal ihr
Markup: „Damit die Zahlen stimmen" wird eine Zeile, die aufklappt, und rückt unter den
laufenden Monat (`uebersicht/CLAUDE.md`). Buchungen und Rücklagen ebenso: Karten rücken
um und klappen ein, im Kopf des Auszugs steht ein Auswahlfeld statt des Namens
(`../CLAUDE.md`, „Mobile first").

Es reicht nicht, wo sich das **Markup** ändert. `DataTable` wird unter 700 px aus einer
Tabelle mit sechs Spalten eine mit zwei, in der die übrigen Werte als zweite Zeile unter
dem Namen stehen. **Zellen zusammenzulegen kann CSS nicht** — es kann sie nur verstecken,
und das hiesse, ihren Inhalt wegzuwerfen statt ihn zu verschieben.

Zwei Dinge, die man beim Benutzen wissen muss:

- **Ohne `matchMedia` gilt BREIT.** jsdom bringt es nicht mit; ohne diesen Ausweg fiele
  jeder Screen-Test um, und mit einer Meldung, die nach der Komponente aussieht statt nach
  der Umgebung. Wer die schmale Form prüfen will, stellt `window.matchMedia` selbst —
  `DataTable.test.tsx` zeigt wie.
- **Die Schwelle steht zweimal da**, hier und in `app.css`. Eine Medienabfrage kann keine
  CSS-Variable lesen (Spezifikation, kein Rückstand der Browser). Wer sie hebt, hebt sie an
  beiden Stellen.

Es ist `useSyncExternalStore` und nicht `useState` plus Effekt: der ERSTE Render muss schon
stimmen, sonst zeichnet ein Telefon einmal die breite Tabelle und ersetzt sie im nächsten
Bild.

## `DataTable` schmal: zwei Spalten, und die Vorgabe wirft nichts weg

Auf einem Telefon war der Scrollrahmen bisher die ganze Antwort: man sah die ersten Spalten
und musste seitwärts schieben, um an den Betrag zu kommen — also an das, wofür man
hingesehen hat. Schmal fällt die Tabelle deshalb auf zwei Spalten zusammen: links der
Bezeichner mit den verschobenen Werten gedämpft darunter, rechts die eine Zahl.

**Es bleibt eine Tabelle und wird keine Kartenliste.** Die Zahl steht in jeder Zeile an
derselben Stelle, und damit bleibt das Einzige erhalten, wofür eine Tabelle da ist: eine
Spalte hinunterlesen, ohne sie zu suchen. Aus demselben Grund bleiben die beiden
Spaltenköpfe stehen — mit ihnen ginge sonst auch die Sortierung, und die zeigt weiterhin
auf die ursprüngliche Spalte, nicht auf die zweite von zwei.

**Die Vorgabe verschiebt, sie streicht nicht.** Ohne Angabe wird die erste Spalte zum
Titel, die erste rechtsbündige zum Wert, und alles Übrige wandert in die zweite Zeile. Das
sieht unaufgeräumt aus und ist Absicht: eine Spalte still fallen zu lassen wäre in einer
Finanz-App eine gekürzte Auskunft, die niemand entschieden hat — und über zwanzig Tabellen
tragen (noch) keine Angabe.

**Aufgeräumt wird je Tabelle, über `column.schmal`** (`titel` · `wert` · `zweitzeile`).
Sobald EINE Spalte das setzt, gilt nur noch das Gesetzte und der Rest fällt weg. Der
Mechanismus ermöglicht das Wegräumen, er nimmt es nicht vorweg.

**In der zweiten Zeile trägt eine Zahl ihren Namen, ein Bedienteil bleibt ganz** (seit
2026-11-22). Vorher stand dort eine abgeschnittene Kette ohne Namen: bei den
Rücklagenvorschlägen `— · 30,00 · 5 ✓ ✕`, unter „Wartet auf Zuordnung" statt der Auswahl
nur `…` — zuordnen ging am Telefon nicht. Zwei Regeln seitdem:

- **Rechtsbündig heisst beschriftet.** Eine rechtsbündige Spalte trägt eine Zahl, und
  „30,00" sagt nicht, ob es die Rate ist oder der Stand; ihr Spaltenkopf geht ihr deshalb
  voran (`.zweitzeile-beschriftung`). Eine linksbündige trägt, was für sich spricht —
  Pille, Datum, Name — und bleibt ohne. Weil das aus `align` folgt, wurde der Bestand
  ohne Zutun lesbarer; wer es je Spalte anders will, setzt `zweitzeileName` (`true`,
  `false` oder ein eigener Name, etwa ohne das € des Kopfes wie im Bericht).
- **Jeder Wert ist ein Stück, das als Ganzes umbricht** (`.datentabelle-zweitteil`).
  Gekürzt wird nur ein einzelner Text, der allein breiter ist als die Zeile; ein Stück mit
  einem Bedienteil darin nie (`:has(…)` in `app.css`) — auch `overflow: hidden` bleibt
  dort weg, sonst schnitte es den Fokusrahmen ab. Die Zeile wird dadurch höher, und das
  ist der Preis: eine Zeile, die ihre Höhe hält und dabei den Knopf verliert, wäre der
  teurere Fehler.
- **Der Trenner „·" steht nie am Rand einer Zeile** (seit 2026-11-22). Er hing vorher als
  Text hinter seinem Stück — und stand, sobald das nächste Stück (oft ein Bedienteil)
  umbrach, allein am Ende der oberen Zeile. Jetzt ist er ein `::before` VOR jedem Stück
  ausser dem ersten, so breit wie der Abstand, und das Stück rückt um diese Breite nach
  links. Mitten in der Zeile liegt er im Abstand; beginnt ein Stück eine neue Zeile,
  ragt er links hinaus, und `clip-path` an der Zeile schneidet ihn ab. Kein JavaScript
  muss messen, wo umgebrochen wurde. Zwei Dinge daran: das Polster von 4 px links
  (mit gleich grossem negativem Rand) hält den Fokusrahmen eines Bedienteils am
  Zeilenanfang ganz, und ein Stück mit Bedienteil ist selbst ein Flex-Behälter —
  sonst läge der Punkt auf der Unterkante eines Symbols und läse sich als Schlusspunkt.

**Die Wertspalte ist so breit wie ihr längster Wert, der Titel bekommt den Rest** (seit
2026-11-22). Davor lag schmal `table-layout: fixed` an und die Wertspalte stand fest auf
`12ch`: ein langer Name konnte die Tabelle so nicht aus dem Bild ziehen, aber jeder Betrag
mit Tausenderstelle stand als `+27.14…` da und jeder längere Spaltenkopf als `BEWEG…` —
abgeschnitten war ausgerechnet die Zahl, wegen der man hinsieht. Jetzt rechnet die Tabelle
wieder selbst (`auto`), und der Schutz gegen den langen Namen sitzt am Titel: seine Hülle
trägt `contain: inline-size` und meldet der Tabelle damit keine Eigenbreite, die Zelle
nimmt per `width: 100%` den Rest und kürzt darin. Das ist spezifiziertes Verhalten (CSS
Containment), anders als `max-width` an einer Zelle. Ein Spaltenkopf bricht schmal um,
statt gekürzt zu werden; der Sortierpfeil hängt per geschütztem Leerzeichen am letzten
Wort. Als Fangnetz trägt der Wert eine Obergrenze von `50vw` — ein Betrag erreicht sie
nie, ein Text als Wert soll dem Titel trotzdem nicht die ganze Zeile nehmen.

## `Modal` schmal: ueber die ganze Hoehe, Fusszeile bleibt stehen

Breit ist er eine 680er Box mit 48 px Luft darueber. Auf einem Telefon hiess das:
Formular ausfüllen, scrollen, „Speichern" suchen — und der Knopf lag unter dem Bildrand,
**ohne dass man das sieht**: der Dialog ist ein eigener Scrollbereich, der Rest der Seite
steht still, es gibt also kein Anzeichen, dass da noch etwas kommt.

Schmal füllt er deshalb den Bildschirm und wird zu drei Teilen, von denen nur der mittlere
scrollt: Kopf, Inhalt, Fusszeile. Damit ist die Handlung immer sichtbar — dieselbe Regel
wie beim Update-Knopf in der Seitenleiste: **Auskunft darf weichen, eine Handlung nicht.**

Zwei Dinge, die man beim Anfassen wissen muss:

- **`position: sticky` an der Fusszeile ist hier der falsche Weg**, obwohl er kürzer wäre.
  Die Box trägt `overflow: hidden` für ihre runden Ecken und ist damit selbst ein
  Scrollbereich, in dem nichts scrollt; das Sticky hätte keine Wirkung, und man sähe es ihm
  nicht an. Drei Teile mit einem scrollenden Mittelstück sagen, was gemeint ist.
- **`min-height: 0` am Inhalt ist Pflicht.** Ein Flex-Kind besteht sonst auf seiner
  Inhaltshöhe und schiebt die Fusszeile aus dem Bild — genau der Fehler, der behoben werden
  sollte, nur eine Ebene tiefer.

**Es steht in CSS (`.dialog-*` in `app.css`), nicht mehr hinter `useSchmal`** — schmal ist
die Grundform, breit kommt per `min-width: 700px` dazu. Am Markup ändert sich nichts, und
dann ist es eine Frage für CSS (siehe `useSchmal` oben). Der Preis: jsdom wendet keine
Medienabfragen an, `Modal.test.tsx` prüft deshalb nur noch die drei Teile, nicht ihre
Masse.

Die Ränder folgen `env(safe-area-inset-*)`: schmal liegt der Dialog unter der Kerbe und
über der Wischleiste, und beide sind je nach Gerät verschieden hoch.

## Zwei Fallen, die man kennen muss

**Klickbare Zeilen der `DataTable` nehmen den Fokus selbst** (seit 2026-11-10): `tabIndex`,
Enter und Leertaste, `aria-current` an der offenen Zeile. Sie bleiben dabei Tabellenzeilen
und werden NICHT `role="button"` wie in `Aufklapptabelle` — dort ist eine Zeile eine
einzelne Buchung, die als Ganzes gelesen wird; hier ist es eine Zeile einer Tabelle, die
eine Vorlesehilfe weiter spaltenweise lesen können soll. Einen `Zeilenlink` braucht es für
die Tastatur damit nicht mehr; für das SEHEN bleibt er der bessere Weg (unten).

**`DataTable` ist die App-Fassung**, nicht die des Design-Systems: sie trägt Sortierung,
Pagination, Zeilenklick, Spaltenbreiten, feste Zeilenhöhe, die Breitenkappung (innerer
Block mit `max-width` je Zelle, plus Fangnetz-Scrollrahmen) und `rowStyle`. Beim Nachziehen
aus dem Design-System nicht überschreiben — dort ist weniger drin.

**Sortieren kann auch jemand anderes** (seit 2026-12-07): mit `aufSortieren` meldet ein
Klick auf den Kopf die nächste Sortierung (auf → ab → ursprünglich, geschlüsselt nach
`column.key`), und `sortierung` sagt, wonach die Zeilen ankommen — die Tabelle stellt sie
dann nicht selbst um. Gebraucht für eine Liste, die seitenweise kommt (der Wortbestand des
Trainings): über die geladenen Zeilen sortiert, stünde das alphabetisch letzte Wort nie oben.

**`Bereich` meldet einen Wechsel des Registers** über `onWahl`, wenn der Bereich die
Nachfrage eines Registers selbst hält (das Training): der Inhalt eines Registers entsteht
bei jedem Wechsel neu und behielte seine Antwort sonst nicht.

`rowStyle(row)` liegt ZULETZT auf der Zeile und ist für `opacity` gedacht: das dämpft den
ganzen Teilbaum auf einmal, auch die Zellen, die ihre Farbe selbst setzen (Beträge). Über
`color` ginge das nicht, die Zellen überschreiben es. Benutzt wird es im Kontoauszug für
Buchungen, deren Buchungstag noch vor uns liegt.

**`IconButton` trennt NAME und ERKLÄRUNG.** `label` ist der Name (er wird `aria-label` und
ist Pflicht), `hinweis` die Erklärung — sie erscheint beim Hovern statt des Namens. Ohne
`hinweis` zeigt der Hover-Text weiter den Namen, so wie bisher.

Wann welches: bei einem Stift genügt der Name, weil das Icon dasselbe sagt. Bei einer Aktion,
deren FOLGEN man nicht ansieht, ist der Name keine Auskunft — „Stilllegen" über einem
Kistensymbol beantwortet nicht, was mit den Buchungen passiert. Dort gehört ein Satz hin.

Und der Name bleibt trotzdem `aria-label`: eine Vorlesehilfe liest in einer Zeile mehrere
Aktionen hintereinander, dort ist kurz und gleichförmig richtig. ARIA gewinnt ohnehin gegen
`title`, das Verhältnis ist also eindeutig und nicht zu verwechseln.

**Ein Knopf, dessen Normalfall eine Absage ist, gehört nicht in eine Zeile.** Gemessen am
Löschen eines Kontos: der Mülleimer konnte für jedes Konto mit Geschichte nur ablehnen, und
eine ehrliche Absage ist immer noch eine Absage. Was möglich ist, entscheidet der Dialog,
bevor jemand klickt — in der Zeile steht dann EIN Symbol, immer dasselbe.

Daran hängt die zweite Hälfte derselben Regel: **ein wechselnder Icon-Satz ist keine
Auskunft.** Verschiedene Zustände einer Zeile sollen nicht verschieden viele Symbole zeigen;
was sich unterscheidet, gehört hinter das Symbol, nicht daneben.

**Einen Tooltip-Baustein gibt es nicht**, und das ist bislang Absicht: `title` kostet nichts
und trägt so weit. Wer einen baut, nimmt Base UI `Tooltip` (Positionierung, Verzögerung,
Berührung) — und muss dann für JEDEN `IconButton` der App entscheiden, was passiert, denn
der Hover-Text ist heute überall der Name.

**`Input` hat kein `onChange`** und ist für berechnete oder abgeleitete Felder gedacht.
Editierbare Texteingaben bauen wir mit echten `<input>` im selben Token-Stil. Wer das
übersieht, baut ein Feld, das sich nicht tippen lässt. Für eine AUSWAHL gilt das nicht mehr
— dafür gibt es `Auswahl` (siehe oben).

Die Tokens liegen getrennt unter `src/styles/`, nicht hier.
