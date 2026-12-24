# `bausteine/` — was sich die Oberfläche, das Training und das Tor teilen

Hier liegt, was `neu/`, `training/` und `zugang/` gemeinsam benutzen: der Einstellungs-Kontext
(`EinstellungenProvider`, `einstellungenKontext`, Quelle von `useGeld`, `useDatum` und
`useProzent`), das Laden (`useNachladen`, `useSeitenweise`, `aenderungen`, `neuladen`), die
Meldungen und die Fehlergrenze, die Bedienteile (`Auswahl`, `Datumsfeld`, `Kaestchen`, `Modal`,
`Button`, `FormField`), die Tabelle und die Reiter des Trainings (`DataTable`, `Bereich`,
`Registerleiste`, `PageHead`, `Card`, `KPIStat`, `Pill`).

**Die Bausteine der Bereiche liegen in `neu/bausteine/`**, mit eigenem Katalog
(`../neu/CLAUDE.md`). Was nur `neu/` braucht, gehört dorthin; hierher gehört, was auch das
Training oder das Tor benutzt, dazu die Mechanik, auf der beide stehen (Laden, Datum, Auswahl).

**Ein Baustein trägt keinen Bereich in einen anderen** (seit 2026-11-16). Was ein Bereich
nicht kennen darf (`CLAUDE.md` des Projekts, „Modulgrenzen"), darf auch kein Baustein, den er
benutzt: keinen Use-Case jenes Bereichs aufrufen, keinen Schlüssel aus seinem Namensraum
zeigen. Ein geteilter Baustein bekommt deshalb einen eigenen Namensraum. Geprüft wird, wer
einen Baustein DIREKT importiert (`src/architektur.test.ts`), hier wie in `neu/bausteine/`.

`Card`, `KPIStat`, `Pill`, `DataTable`, `Button` und `FormField` stammen aus einem
Design-System ausserhalb des Repos und gehören seitdem der App: wer dort etwas nachzieht,
überschreibt nicht, was hier weiterentwickelt wurde. `index.ts` bündelt sie; die übrigen werden
einzeln importiert.

## `Kaestchen` — ankreuzen, auf Base UI `Checkbox`

Der Ersatz für `<input type="checkbox">`, das sonst an jeder Stelle seine eigene Hülle
bekommt, mal mit `accentColor`, mal ohne — also in zwei Farben. Zwei Dinge, die man beim
Benutzen wissen muss:

- **Der Name.** Mit Text als `children` steht es in einem `<label>`, und der Text ist der
  Name; ohne Text ist `label` Pflicht. Stehen beide da, gilt `label` — und dafür braucht
  es einen Umweg: Base UI verweist per `aria-labelledby` auf das GANZE Label, und das
  gewinnt gegen `aria-label`. Das Kästchen bekäme sonst den ganzen Absatz daneben als Namen.
- **`oben`** für Text über mehrere Zeilen: das Kästchen steht dann neben der ersten Zeile
  und nicht neben der Mitte.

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
- **Die Optionen kommen als Liste, nicht als Kinder.** An den meisten Stellen entstehen die
  Optionen ohnehin aus einem `map` über Konten, Kategorien oder Verträge — eine Liste
  hereinzureichen ist dort weniger Code, nicht mehr. **Gruppen** gehen über dieselbe Liste
  (seit 2026-11-22): `gruppe` an der Option, aufeinander folgende mit derselben Überschrift
  stehen in einem Base-UI-`Select.Group`.

## `Modal` — der Dialog, auf Base UI `Dialog`

**Base UI liegt darunter**, weil Escape, Klick daneben und ein Portal nicht reichen, um
einen Dialog mit der Tastatur benutzbar zu machen. Von dort kommen: Fokus beim Öffnen IM
Dialog, Tabulatortaste bleibt darin, Fokus beim Schliessen zurück an den Auslöser, Seite
dahinter gesperrt, Name über den Titel, ein benannter Schliessknopf statt eines blossen „✕".
Ein „+" steht nicht im Kopf — der Dialog geht auch zum Bearbeiten auf.

**Der Layer hängt per Portal am `document.body`.** Ein Modal wird dort gerendert, wo es
aufgeht, womöglich mitten in einer Tabellenzelle. Steht über ihm irgendwo eine `opacity`,
erbt ein `position: fixed`-Kind sie: der Dialog erscheint durchscheinend und liegt im Stapel
der Zeile statt über der Seite. Das Portal von Base UI nimmt ihn aus dem Baum.

**Escape schliesst nur den OBERSTEN Dialog** — den auslösenden nie. Base UI kennt
verschachtelte Dialoge selbst — **unter einer Bedingung: der innere wird IM äusseren
gerendert**, im React-Baum, nicht daneben. Und Base UI **verbraucht** die Taste
(`preventDefault`): was sonst auf Escape hört, sieht sie als erledigt.

**Wohin der Fokus beim Öffnen geht, entscheidet `Modal`, nicht Base UI.** Base UI nimmt
das erste fokussierbare Element — bei uns der Schliessknopf im Kopf. Wer einen Dialog
öffnet, um etwas einzutragen, landete auf „schliessen". `Modal` nimmt deshalb, in dieser
Reihenfolge: das Feld mit `data-erstes-feld` (und beschreibbar); sonst das erste **Feld zum Schreiben** im INHALT
(`input` für Text oder Zahl, `textarea` — nicht gesperrt, nicht nur lesbar, nicht
versteckt); sonst das erste Ziel im Inhalt; und erst wenn dort keins ist, den Standard.
Das Feld steht vor dem ersten Ziel, weil vorn oft ein Knopf sitzt (eine `Auswahl`) — dann stünde der Zeiger beim Öffnen in keinem Feld,
obwohl es eines gibt.

**Steht das gemeinte Feld nicht vorn, sagt der Dialog es mit `data-erstes-feld`.** Der
häufige Fall: ein vorbelegtes Feld vor dem gemeinten. `Modal` rät nicht, welches Feld gemeint ist; wer
einen Dialog baut, in dem das erste Feld schon ausgefüllt dasteht, setzt die Angabe. Ein
gesperrtes Feld mit der Angabe zählt nicht, dann gilt wieder die Reihenfolge oben.

**Nicht `autoFocus`, und das ist der Grund für das Attribut (seit 2026-12-05):** React
fokussiert ein `autoFocus`-Feld beim Einhängen, also vor jeder Regel in `Modal`, und die
Entscheidung „Tastatur ja oder nein" liesse sich nur an jeder der Stellen einzeln
bedingen. Mit `data-erstes-feld` sagt das Feld nur, WAS gemeint ist, und `Modal` entscheidet
an einer Stelle, OB fokussiert wird.

**Mit dem Finger geht der Fokus auf den Dialog selbst** (`useTouch`, Abfrage
`(hover: none) and (pointer: coarse)`). Ein fokussiertes Schreibfeld lässt die
Bildschirmtastatur aufspringen und verdeckt den Inhalt. Tastatur und Vorlesehilfe bleiben im Dialog (Escape schliesst,
Tab geht hinein). Entschieden wird an der Bedienart und **nicht** an der Breite
(`useSchmal`): ein schmales Fenster am Rechner hat eine Tastatur, ein Tablet ein breites
Fenster ohne. Ohne `matchMedia` (jsdom) gilt „kein Touch", wie bei `useSchmal`; Tests
stellen die Abfrage selbst (`Modal.test.tsx`).

**Enter in einem Eingabefeld löst die Hauptaktion aus** (seit 2026-12-01) — einmal hier,
nicht an jedem Feld. Die Dialoge sind kein `<form>`, das Absenden per Enter gibt es also
nicht geschenkt, und einzeln nachgerüstet fehlt es an fast allen. Was „Hauptaktion" heisst,
liest `Modal` am Aufbau ab: **der EINE `variant="primary"`-Knopf im `footer`**, ersatzweise
im Inhalt. Daraus folgt für jeden Dialog, der etwas speichert:

- **Genau ein `primary`, und er steht im `footer`.** Bei zweien rät `Modal` nicht und tut
  nichts; ist er gesperrt (`disabled`, `laeuft`), geht es auch mit Enter nicht.
- **Nur aus einem Feld, in dem Enter sonst nichts tut.** Nicht aus einem `textarea`
  (Zeilenumbruch), nicht von einem Knopf (Enter drückt ihn — auch „Abbrechen"), nicht aus
  einem Feld mit eigener Rolle (`combobox`) oder offener Liste.
- **Wer Enter selbst verbraucht, behält sie** (`preventDefault`): ein Feld mit `beiEnter`. Ein Feld, das bei Enter nur ÜBERNIMMT und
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
Klick oder eine Taste darin erreicht jeden Handler darüber. Eine klickbare Zeile hielte ihn für
ihren eigenen, und ein äusserer Dialog läse die Enter als sein Speichern. Wer oberhalb einer Stelle, an der ein Dialog aufgehen kann, auf Klick oder Taste
hört, prüft deshalb, ob das Ziel in seinem eigenen DOM liegt — für Tabellenzeilen steht das
in `zeilenklick.ts`, für den Dialog in `Modal` selbst.

**`warnung` macht ihn zum `AlertDialog`** — für Rückfragen vor etwas, das nicht
zurückgeht. Die Vorlesehilfe meldet eine Warnung, und ein Klick NEBEN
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

## `Passwortdialog` — das Server-Passwort

Einer für alle Handlungen, die es verlangen: je Handlung neu gefragt, nie gemerkt, ein Fehler
bleibt im Dialog stehen. Mit `geheimnis` fragt er auch einen Wert, der nur hingeht (PIN,
Produktnummer). Eine zweite Maske für dasselbe Passwort wäre eine zweite Stelle, die es halten
könnte.

## `useNachladen` — holen, wenn es gezeigt wird

- **Ladezustand:** `laedt` wahr und `wert` `null`, solange die Antwort fehlt.
- **Die jüngste Frage gewinnt.** Ändert sich eine Abhängigkeit, wird die Antwort der vorigen
  Frage verworfen: wer zweimal schnell den Monat wechselt, sieht nie den ersten.
- **Ein Fehler wird gemeldet** (`fehlerMelden`) und lässt `laedt` fallen; ein „lädt", das
  stehen bleibt, wäre eine stille Störung.

`laden` ist `null`, solange nichts zu holen ist. **`behalten`** lässt die alte Antwort stehen,
bis die neue da ist. Richtig ist das, wo eine neue Frage dieselbe Sache anders zeigt (ein
anderer Zeitraum). Falsch ist es, wo sie eine ANDERE Sache meint (ein anderes Budget): dort
stünden kurz die Zahlen der vorigen unter dem neuen Namen. Geprüft in `useNachladen.test.tsx`.

## `useSeitenweise` und `WeitereLaden` — eine Liste Seite für Seite

- **Schlüssel und Filter sind zwei Arten von Wechsel.** Wechselt der Schlüssel (ein anderes
  Konto), ist die alte Liste weg, bis die neue da ist. Ändert sich nur der Filter, bleiben die
  alten Zeilen stehen, damit die Liste beim Tippen nicht flackert. Beide Male beginnt sie bei
  der ersten Seite.
- **Weitere Zeilen hängen an**, ab der Zahl der geladenen. Die Seitenwahl zählt Positionen
  (`application/seitenwahl.ts`): schreibt zwischen zwei Seiten jemand etwas dazu, verschiebt
  sich die Grenze; `zeilenId` lässt eine Zeile weg, die so zweimal käme.
- **`neuLaden` holt so viele Zeilen, wie geladen sind**, in einem Aufruf: nach einer Änderung
  bleibt die Liste, wo man war.
- **`WeitereLaden` steht nur da, wenn es mehr gibt**, mit „n von m geladen" daneben (im
  Training; in `neu/` heisst es `WeitereZeilen`).

## `aenderungen.ts` — hören, was ein Schreibaufruf geändert hat

`useAenderung` meldet eine Seite für die Änderungsmeldungen an
(`application/aenderungsmeldung.ts`), die die Tür nach jedem gelungenen Schreibaufruf
verteilt (`dienstzugang.ts`, `beiAenderung`), lokal wie über die Leitung derselbe Weg. Es ist
die EINE Stelle, an der die Oberfläche Meldungen empfängt; `neu/bausteine/frisch.ts` baut darauf.

**Er speichert nichts**: keine Meldung, keine Antwort, kein Ergebnis einer anderen Seite. Die
Entscheidung des Eigentümers für das Fenster („kein Bestand auf dem Gerät, kein Abgleich") gilt
auch für den Arbeitsspeicher: ein Zwischenspeicher, den Meldungen pflegen, wäre ein Abgleich im
Kleinen. Eine Seite, die nicht offen ist, verpasst die Meldung und lädt beim Öffnen frisch.

## `Datumsfeld` — ein Datum eingeben oder aussuchen

Der Ersatz für `<input type="date">`. Der Wert ist immer ISO (`yyyy-mm-dd`) oder leer;
angezeigt und gelesen wird in der Sprache des Nutzers.

**Es ist eine EINGABE mit Kalenderknopf, kein blosser Knopf.** Ein Knopf wäre schöner
anzusehen und im Gebrauch ein Rückschritt: wer ein Datum kennt, tippt es schneller, als er
es im Kalender sucht, und das native Feld konnte das.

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

## `useSchmal` — die einzige Layout-Frage in JavaScript

Sonst gilt: die Fensterbreite ist eine Frage, die CSS selbst beantwortet, und in `app.css`
steht die schmale Form ohne Abfrage da. Das reicht, solange sich nur das AUSSEHEN ändert.

**Benutzt wird es nur von `DataTable`.** Die Formen des Rahmens (Handy, Tablet, Rechner) sind
eine andere Frage und stehen in `neu/bausteine/form.ts`. Der `Modal` gehört nicht dazu: dort
ändert sich nur das Aussehen, und das steht in CSS.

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

Ein Scrollrahmen allein genügt auf einem Telefon nicht: man sähe die ersten Spalten und
müsste seitwärts schieben, um an den Betrag zu kommen — also an das, wofür man hingesehen
hat. Schmal fällt die Tabelle deshalb auf zwei Spalten zusammen: links der Bezeichner mit
den verschobenen Werten gedämpft darunter, rechts die eine Zahl.

**Es bleibt eine Tabelle und wird keine Kartenliste.** Die Zahl steht in jeder Zeile an
derselben Stelle, und damit bleibt das Einzige erhalten, wofür eine Tabelle da ist: eine
Spalte hinunterlesen, ohne sie zu suchen. Aus demselben Grund bleiben die beiden
Spaltenköpfe stehen — mit ihnen ginge sonst auch die Sortierung, und die zeigt weiterhin
auf die ursprüngliche Spalte, nicht auf die zweite von zwei.

**Die Vorgabe verschiebt, sie streicht nicht.** Ohne Angabe wird die erste Spalte zum
Titel, die erste rechtsbündige zum Wert, und alles Übrige wandert in die zweite Zeile. Das
sieht unaufgeräumt aus und ist Absicht: eine Spalte still fallen zu lassen wäre in einer
Finanz-App eine gekürzte Auskunft, die niemand entschieden hat.

**Aufgeräumt wird je Tabelle, über `column.schmal`** (`titel` · `wert` · `zweitzeile`).
Sobald EINE Spalte das setzt, gilt nur noch das Gesetzte und der Rest fällt weg. Der
Mechanismus ermöglicht das Wegräumen, er nimmt es nicht vorweg.

**In der zweiten Zeile trägt eine Zahl ihren Namen, ein Bedienteil bleibt ganz** (seit
2026-11-22). Sonst stünde dort eine abgeschnittene Kette ohne Namen (`— · 30,00 · 5 ✓ ✕`)
oder statt einer Auswahl nur `…`, und zuordnen ginge am Telefon nicht. Die Regeln dazu:

- **Rechtsbündig heisst beschriftet.** Eine rechtsbündige Spalte trägt eine Zahl, und
  „30,00" sagt nicht, ob es die Rate ist oder der Stand; ihr Spaltenkopf geht ihr deshalb
  voran (`.zweitzeile-beschriftung`). Eine linksbündige trägt, was für sich spricht —
  Pille, Datum, Name — und bleibt ohne. Das folgt aus `align`; wer es je Spalte anders will,
  setzt `zweitzeileName` (`true`, `false` oder ein eigener Name).
- **Jeder Wert ist ein Stück, das als Ganzes umbricht** (`.datentabelle-zweitteil`).
  Gekürzt wird nur ein einzelner Text, der allein breiter ist als die Zeile; ein Stück mit
  einem Bedienteil darin nie (`:has(…)` in `app.css`) — auch `overflow: hidden` bleibt
  dort weg, sonst schnitte es den Fokusrahmen ab. Die Zeile wird dadurch höher, und das
  ist der Preis: eine Zeile, die ihre Höhe hält und dabei den Knopf verliert, wäre der
  teurere Fehler.
- **Der Trenner „·" steht nie am Rand einer Zeile** (seit 2026-11-22). Als Text hinter
  seinem Stück stünde er, sobald das nächste Stück (oft ein Bedienteil) umbricht, allein am
  Ende der oberen Zeile. Er ist deshalb ein `::before` VOR jedem Stück ausser dem ersten, so
  breit wie der Abstand, und das Stück rückt um diese Breite nach links. Mitten in der Zeile
  liegt er im Abstand; beginnt ein Stück eine neue Zeile, ragt er links hinaus, und
  `clip-path` an der Zeile schneidet ihn ab. Kein JavaScript muss messen, wo umgebrochen
  wurde. Zwei Dinge daran: das Polster von 4 px links (mit gleich grossem negativem Rand)
  hält den Fokusrahmen eines Bedienteils am Zeilenanfang ganz, und ein Stück mit Bedienteil
  ist selbst ein Flex-Behälter — sonst läge der Punkt auf der Unterkante eines Symbols und
  läse sich als Schlusspunkt.

**Die Wertspalte ist so breit wie ihr längster Wert, der Titel bekommt den Rest** (seit
2026-11-22). Mit `table-layout: fixed` und einer Wertspalte fester Breite könnte ein langer
Name die Tabelle zwar nicht aus dem Bild ziehen, aber jeder Betrag mit Tausenderstelle und
jeder längere Spaltenkopf würde gekürzt — abgeschnitten wäre ausgerechnet die Zahl, wegen
der man hinsieht. Die Tabelle rechnet deshalb selbst (`auto`), und der Schutz gegen den
langen Namen sitzt am Titel: seine Hülle trägt `contain: inline-size` und meldet der Tabelle
damit keine Eigenbreite, die Zelle nimmt per `width: 100%` den Rest und kürzt darin. Das ist
spezifiziertes Verhalten (CSS Containment), anders als `max-width` an einer Zelle. Ein
Spaltenkopf bricht schmal um, statt gekürzt zu werden; der Sortierpfeil hängt per
geschütztem Leerzeichen am letzten Wort. Als Fangnetz trägt der Wert eine Obergrenze von
`50vw` — ein Betrag erreicht sie nie, ein Text als Wert soll dem Titel trotzdem nicht die
ganze Zeile nehmen.

**Eine klickbare Zeile nimmt den Fokus selbst**: `tabIndex`, Enter und Leertaste,
`aria-current` an der offenen Zeile. Sie bleibt eine Tabellenzeile und wird NICHT
`role="button"`: eine Vorlesehilfe soll sie weiter spaltenweise lesen können. Was ihr und was
einem Bedienteil darin gehört, entscheidet `zeilenklick.ts`.

**Sortieren kann auch jemand anderes**: mit `aufSortieren` meldet ein Klick auf den Kopf die
nächste Sortierung (auf → ab → ursprünglich, geschlüsselt nach `column.key`), und `sortierung`
sagt, wonach die Zeilen ankommen. Gebraucht für eine Liste, die seitenweise kommt (der
Wortbestand des Trainings): über die geladenen Zeilen sortiert, stünde das alphabetisch letzte
Wort nie oben.

**`Bereich` meldet einen Wechsel des Registers** über `onWahl`, wenn der Bereich die Nachfrage
eines Registers selbst hält (das Training): der Inhalt eines Registers entsteht bei jedem
Wechsel neu und behielte seine Antwort sonst nicht.

## `Modal` schmal: ueber die ganze Hoehe, Fusszeile bleibt stehen

Breit ist er eine 680er Box mit 48 px Luft darueber. Auf einem Telefon hiesse das: Formular
ausfüllen, scrollen, „Speichern" suchen — und der Knopf läge unter dem Bildrand, **ohne dass
man das sieht**: der Dialog ist ein eigener Scrollbereich, der Rest der Seite steht still,
es gibt also kein Anzeichen, dass da noch etwas kommt.

Schmal füllt er deshalb den Bildschirm und wird zu drei Teilen, von denen nur der mittlere
scrollt: Kopf, Inhalt, Fusszeile. Damit ist die Handlung immer sichtbar: **Auskunft darf weichen, eine Handlung nicht.**

Zwei Dinge, die man beim Anfassen wissen muss:

- **`position: sticky` an der Fusszeile ist hier der falsche Weg**, obwohl er kürzer wäre.
  Die Box trägt `overflow: hidden` für ihre runden Ecken und ist damit selbst ein
  Scrollbereich, in dem nichts scrollt; das Sticky hätte keine Wirkung, und man sähe es ihm
  nicht an. Drei Teile mit einem scrollenden Mittelstück sagen, was gemeint ist.
- **`min-height: 0` am Inhalt ist Pflicht.** Ein Flex-Kind besteht sonst auf seiner
  Inhaltshöhe und schiebt die Fusszeile aus dem Bild — genau der Fehler von oben, nur eine
  Ebene tiefer.

**Es steht in CSS (`.dialog-*` in `app.css`), nicht hinter `useSchmal`** — schmal ist die
Grundform, breit kommt per `min-width: 700px` dazu. Am Markup ändert sich nichts, und dann
ist es eine Frage für CSS (siehe `useSchmal` oben). Der Preis: jsdom wendet keine
Medienabfragen an, `Modal.test.tsx` prüft deshalb nur die drei Teile, nicht ihre Masse.

Die Ränder folgen `env(safe-area-inset-*)`: schmal liegt der Dialog unter der Kerbe und
über der Wischleiste, und beide sind je nach Gerät verschieden hoch.

## Karten und Abstände im Training

- **Inhalt steht in einer `Card`, und keine Karte IN einer Karte.** Zwei Rahmen um dieselbe
  Sache rücken den Inhalt zweimal ein; `kartenschachtelung.test.tsx` prüft es am gerenderten
  DOM, weil die Verschachtelung erst dort entsteht.
- **Der Abstand ZWISCHEN Karten kommt vom Behälter** (`.screen`, `Registerleiste stapeln`), nie
  von der Karte. Innerhalb ordnen `Stapel` und `Zeile` (`Anordnung`) mit Abständen aus der
  Token-Reihe.

Die Tokens liegen getrennt unter `src/styles/`, nicht hier.
