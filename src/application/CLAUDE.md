# `application/` — Use-Cases und Ports

Diese Schicht **orchestriert**: sie holt über Ports, ruft den Kern, schreibt zurück. Sie
enthält selbst **keine Geschäftslogik** — wer hier rechnet oder entscheidet, hat eine Regel
am Kern vorbeigebaut, und der nächste Aufrufer erfindet sie neu.

`application` kennt nur `core`, nie einen Adapter. Geprüft in `src/architektur.test.ts`.

## Was hierher gehört — auch beim Lesen

**Alles, was AUSWÄHLT oder RECHNET.** Welche Buchungen zu einem Budget zählen, was im
Register steht, wie der Monat aussieht: das sind Entscheidungen, und Entscheidungen liegen
hinter einem Use-Case. Auch beim reinen Lesen. Eine Seite bekommt **fertige Sichten, keine
Rohteile**.

Der Grund ist nicht Symmetrie: galt die Regel nur fürs Schreiben, hatten Leseregeln keine
Heimat — „welche Buchung zählt gegen ein Budget" wird dann an mehreren Stellen unabhängig
erfunden und an einer vergessen, und dieselbe Übersicht zeigt für dasselbe Budget zwei
verschiedene Werte.

**Ein Use-Case liefert das Ergebnis, nicht die Basis dafür** (seit 2026-12-07). Ein
Ladeaufruf, der eine Sicht über alle Buchungen zurückgibt, damit der Bildschirm daraus
selbst einen Monat, einen Verlauf oder eine Auswahl rechnet, hält die Regel oben nur dem
Namen nach: gerechnet wird dann doch in der Oberfläche, und im Server-Betrieb geht die
Basis jedes Mal ganz über die Leitung. Was ein Bildschirm erst auf eine Handlung zeigt,
fragt er mit einem eigenen kleinen Use-Case nach (`abschlussvorschauLaden`,
`kaufsucheLaden` …). Die Regel und ihre Altlast stehen in `adapters/ui/CLAUDE.md`, „Die Oberfläche zeigt nur
an".

`index.ts` ist die Import-Fläche der UI: **Vokabular** (Domänentypen, wertfreie Helfer wie
`geldFormatieren`, `KONTOTYPEN`) wird durchgereicht, **Entscheidungen** nur als Use-Case.
Ein Typ trifft keine Entscheidung — ihn zu kapseln wäre Zeremonie.

## Die Anwendungsgrenze prüft

Hier kommen fremde Werte an — aus Formularen, aus Dateien, von der Bank. Deshalb ist das
die Stelle, an der geprüft wird:

- **`istCent()`** bei jedem Betrag, den ein Use-Case annimmt. Das ist die Durchsetzung der
  Cent-Invariante; ohne sie sickert irgendwann ein Float durch.
- **Form per Regex, Existenz im Kern.** Ein Datums-Regex sagt „sieht aus wie ISO", nicht
  „diesen Tag gibt es" — `parseIso` wirft, und das soll es auch.

## Gliederung

Bereiche wie im Kern (`buchung/`, `konten/`, `budgets/`, `vertraege/`, `kategorien/`,
`klassifikator/`, `ruecklagen/`, `dubletten/`, `stammdaten/`) plus die eigenen Kontexte
`import/` und `fints/`. In `kategorien/` liegt nur der Baum (Standardkategorien,
`kategorieAnlegen`); was mit dem Erkennen zu tun hat — Training, Merkmale, Trainingsmaterial,
der Abgleich und die Kategorisierungskette (`vorschlag.ts`: Umbuchung → Vertrag → Quelle →
Modell) —, liegt in `klassifikator/`. Der Baum braucht nichts Fachliches, das Erkennen liest
Zahlungsspuren und Verträge; in einem Ordner stünde der Baum mit über der Buchung.

Direkt in `src/application/` bleibt, was keinem Bereich gehört: `index.ts` (Fassade zur UI), `ports.ts`
(die Interfaces, von vielen Stellen benutzt), `bootstrap.ts`, `einstellungen.ts` und die
querliegenden Sichten `uebersicht.ts` und `analysesichten.ts` — die rechnen absichtlich über
mehrere Bereiche.
Und `abrufAusfuehren.ts`, die Klammer um einen Bankabruf: es holt über `fints/` und schickt
das Ergebnis durch Import, Buchung, Verträge und Depot. `fints/` steht in der Rangfolge
unter allen vieren und darf sie nicht kennen — die Orchestrierung über sie gehört deshalb
keinem von ihnen, sondern hierher. Ebenso `importUebernehmen.ts`, dasselbe für eine
Datei: es lädt die Quellen der Kategorisierungskette und reicht sie dem Import herein, der
sie selbst nicht kennen darf (`UebernahmeDeps.vorschlag`). Ebenso `stammdatensichten.ts`: es lädt Personen, Konten
und den Kategorienbaum in einem Zug und rechnet die Kontostände über den Buchungsbestand —
eine Sicht über vier Bereiche. Ebenso `buchungsdetail.ts` und `einordnungssicht.ts`: was
das Buchungsblatt zeigt, zieht Verträge,
Rücklagen und Budgets zusammen, die alle über der Buchung liegen — in `buchung/` kannte
ein Bereich seine höheren, gegen die Rangfolge. Ebenso die Sichten eines Kontos:
`kontoseiten.ts` mit `kontensichten.ts` (Konto, Belege, Dubletten, Buchungen), `herkunftsicht.ts` (Konto, Belege und ob ihre Buchung noch steht) und `kontobelegung.ts` (Kontostand
gegen die Ansprüche der Rücklagen, mit Budgets und Verträgen), dazu `freiJeKonto.ts`
(was je Konto bis zum Monatsende frei bleibt, mit jedem Abzug). Im Bereich `konten/`
kannte das Konto, was über ihm liegt. Ebenso `inboxsicht.ts`, die Review-Inbox: sie zieht
Belege und Läufe (`import`), den Dublettenverdacht (`dubletten`) und die
Kategorisierungskette (`klassifikator`) zusammen. Ebenso `getrageneZeilen.ts`, die Buchungen auf
dem Blatt eines Budgets und einer Rücklage, die beide gleich zeigen. Ebenso `geldwochensicht.ts`, die
Liquiditätsvorschau nach Wochen. Der Abgleich und der Kontostands-Anker
(`buchung/abgleichsicht.ts`, `buchung/kontostandAnker.ts`) rechnen dagegen nur über die
Buchungen eines Kontos und liegen bei der Buchung. Angelegt wird dagegen je Bereich (`kontoAnlegen` in
`konten/`, `kategorieAnlegen` in `kategorien/`, `personAnlegen` in `stammdaten/`).

**Die Seiten der Oberfläche: je Seite EIN Aufruf, und er trägt nur, was dort steht**
(seit 2026-12-23, geprüft in `src/adapters/analyseseiten.test.ts`, `src/adapters/bankseiten.test.ts`, `src/adapters/buchungspflege.test.ts`, `src/adapters/budgetseiten.test.ts`, `src/adapters/einstellungsseiten.test.ts`, `src/adapters/kontoseiten.test.ts`, `src/adapters/ruecklagenseiten.test.ts`, `src/adapters/vermoegensseiten.test.ts`, `src/adapters/vertragsseiten.test.ts` und `src/adapters/vorsorgeseiten.test.ts`):

| Aufruf | Use-Case | zeigt |
|---|---|---|
| `uebersichtsstand` | `uebersichtsstand.ts` | frei, Zahl der Aufgaben, zuletzt gebucht, was noch kommt (je fünf Zeilen, die Summen über alle), Konten, monatliche Budgets |
| `kommtNoch` | `kommtNoch.ts` | alles, was bis zum Ende des nächsten Monats noch kommt, seitenweise, erst auf Nachfrage |
| `monatsplan` | `monatsplan.ts` | der laufende Monat je Zeile: bis heute gebucht, noch erwartet, am Ende |
| `kontostand` | `kontoseiten.ts` | ein Konto mit jedem Abzug, dazu die Auswahl aller Konten |
| `kontomonat` | `kontoseiten.ts` | die Buchungen eines Monats, mit Stand am Anfang und am Ende |
| `kontosuche` | `kontoseiten.ts` | was auf einem Konto zur Suche passt, über alle Monate, seitenweise; ohne Kontostand |
| `kontolaeufe`, `kontolauf` | `herkunftsicht.ts` | jeder Abruf und jede Datei eines Kontos, auch was nichts Neues brachte; die Zeilen eines davon |
| `kontowochen` | `geldwochensicht.ts` | die nächsten fünf Wochen, erst auf Nachfrage |
| `ausgabenmonat` | `analyseseiten.ts` | ein Monat je oberster Kategorie gegen den Schnitt der fünf davor |
| `ausgabenblatt` | ebenda | eine Kategorie samt Unterkategorien: der Verlauf dieser Monate, die Buchungen seitenweise |
| `ohneBudget`, `ohneBudgetBlatt` | ebenda | was in einem Monat weder Vertrag noch Budget noch Rücklage trug, je Kategorie; die Buchungen dahinter, erst auf Nachfrage |
| `ausgabenverlauf` | ebenda | eingenommen, gekostet, übrig je abgeschlossenem Monat oder je Jahr |
| `geldausblick` | `geldwochensicht.ts` | alle Wochen der Liquiditätsvorschau, ein Konto oder alle für den Alltag zusammen |
| `aufgaben` | `aufgabensicht.ts` | „Zu erledigen": Buchungen zum Ansehen, Doppelte, und wie viele Zeilen aus einer Datei warten |
| `buchungsblatt` | `buchungsblatt.ts` | eine Buchung mit Budget, Vertrag und weiteren vom selben Empfänger |
| `buchungsbearbeitung` | `buchungsbearbeitung.ts` | was sich an einer Buchung ändern lässt, was dafür zur Wahl steht und als was sie zählt, erst auf Nachfrage |
| `buchungsverlauf` | ebenda | was an ihr geändert wurde, und ob es sich zurücknehmen lässt |
| `eintragskonten` | ebenda | die Konten, auf denen man von Hand einträgt |
| `budgetsstand` | `budgets/budgetseiten.ts` | beide Arten von Budgets, die zwei Summen, Vorschläge |
| `budgetjahr`, `budgetdetails` | ebenda | ein Jahr nach Monaten, bis zum Ende des nächsten; die Budgets eines Monats, erst wenn er gewählt ist |
| `budgetbedarf` | ebenda | was die Budgets heute je Konto beanspruchen, aus derselben Rechnung wie `frei`, und ob es dort ist |
| `budgetliste` | ebenda | jedes Budget mit Betrag, Beginn und Konto, auch noch nicht begonnene |
| `budgetblatt` | ebenda | ein Budget: Stand, Buchungen des Monats, Verlauf, Beträge |
| `budgetwahl`, `budgetannahme` | ebenda | das Formular „Neues Budget": was zur Wahl steht, und was sich aus einer Kategorie annehmen lässt |
| `ruecklagenseite` | `ruecklagen/ruecklagenseiten.ts` | jede Rücklage mit Stand, Ziel und was fehlt, die zwei Summen, was auf eine Zuordnung wartet |
| `ruecklagenjahr`, `ruecklagenmonat` | ebenda | was am Ende jedes Monats eines Jahres zurückgelegt war, kommende nach Plan; ein Monat je Rücklage mit ihren Buchungen, im laufenden auch, was noch aussteht |
| `ruecklagendetails` | ebenda | die Rücklagen je Art (Seite „Alle“); `zusammen` und `monat` liest nur noch eine ältere App |
| `ruecklageblatt` | ebenda | eine Rücklage: Stand, was wartet, Buchungen seit dem Beginn, Verlauf, Beträge oder Ziele |
| `ruecklagenformular` | ebenda | das Formular „Neue Rücklage": Konten und Kategorien zur Wahl |
| `ruecklagengeschichte` | ebenda | jedes Mal, dass eine Rücklage gebraucht oder abgeschlossen wurde, erst auf Nachfrage |
| `zuordenbareBuchungen` | `ruecklagen/ruecklagensuche.ts` | Buchungen, die sich einer Rücklage zuordnen lassen, höchstens acht zum Suchtext |
| `vorsorgeueberblick` | `vorsorge/vorsorgeseiten.ts` | reicht es, was ist da, was kommt je Monat dazu, und die Rechnung dahinter mit ihren Annahmen |
| `vorsorgedetails` | ebenda | jeder Posten, der zählt, jeder Vertrag, der einzahlt, sechs Monatsstände |
| `vermoegensstand` | `vermoegen/vermoegensseiten.ts` | was bleibt, Besitz und Schulden, und jede Zeile, aus der die Summen bestehen |
| `vermoegensdetails` | ebenda | die Papiere je Depot |
| `vermoegensverlauf` | ebenda | was an jedem Monats- oder Jahresende blieb, und woraus |
| `vermoegensblatt`, `depotblatt` | ebenda | ein Vermögenswert, eine Schuld mit allem Eingetragenen; ein Depot |
| `depotverlauf` | ebenda | der Wert eines Depots an jedem Monats- oder Jahresende |
| `vermoegenswahl` | ebenda | die Formulare: Verträge und Vermögenswerte zur Wahl |
| `vorsorgewahl` | ebenda | jedes Depot, Konto und jeder Vermögenswert, und ob es zur Vorsorge zählt |
| `vertragsstand` | `vertraege/vertragsseiten.ts` | was diesen Monat noch abgeht und was schon abging, Vorschläge |
| `vertragsjahr`, `vertragsmonat` | ebenda | ein Jahr nach Monaten; die Zahlungen eines Monats, erst wenn er gewählt ist |
| `vertragsuebersicht` | ebenda | alle Verträge mit Turnus, letzter und nächster Buchung |
| `vertragsblatt` | ebenda | ein Vertrag: Angaben, Buchungen seitenweise, die letzten Zahlungen |
| `vertragsregel` | `vertraege/vertragsregel.ts` | woran die Buchungen eines Vertrags zu erkennen sind |
| `vertragswahl`, `vertragsannahme` | `vertraege/vertragsseiten.ts` | das Formular „Neuer Vertrag": was zur Wahl steht, und was die Buchungen über einen Namen sagen |
| `kontoangaben` | `konten/kontoAendern.ts` | die Maske „Konto ändern": ein Konto und die Personen zur Wahl; geschrieben wird mit `kontoAendern` |
| `kontoabgleich` | `buchung/abgleichsicht.ts` | der Abgleich eines Kontos, die jüngsten zwölf Stichtage und Lücken |
| `entwuerfe` | `entwuerfe.ts` | was eine Datei brachte und noch nicht verbucht ist, seitenweise; gewählt über alle Zeilen (`inboxsicht.ts`) |
| `bankkontenwahl` | `fints/bankkontenUebernehmen.ts` | womit sich die Konten verbinden lassen, die die Bank gerade gemeldet hat |
| `bankzugangsseite` | `fints/bankzugangsseite.ts` | die Bankzugänge der Einstellungen: Namen, Konten (auch wie die Bank sie nummeriert), Tage, TAN-Verfahren; nie Ausweis, Anmeldename oder Bankparameter |
| `sicherungsstand` | `sicherung.ts` | wie viele Tagessicherungen es gibt, von wann bis wann |

**„Ausgegeben" und „gekostet" sind zwei Zahlen** (`analyseseiten.ts`). Ausgegeben ist das Gebuchte
in seinem Monat, bis heute. Gekostet und übrig kommen aus der Ergebnisrechnung mit Monatsanteilen
und sind für jeden Monat dieselben wie in `analysekosten`, also wie „Übrig geblieben" der Übersicht.
Der laufende Monat fehlt in `ausgabenverlauf`: ihn rechnet `monatsplan` nach Fälligkeit, und der
Ausblick zeigt dessen Zahl.

Drei Regeln, die für jede weitere Seite gelten:

- **Was dasselbe meint, kommt aus derselben Funktion**, nicht aus einer zweiten Rechnung: frei
  aus `freiJeKontoAus`, der Budgetrest aus `budgetstaende`, was aus Verträgen noch kommt aus
  `vorschauAlleKonten`, die Aufgaben aus `aufgabenAus`.
  Die Seiten stehen nebeneinander, und ein Unterschied sähe aus wie ein Fehler im Geld.
- **Ein Aufruf liest eine grosse Tabelle höchstens einmal ganz.** Deshalb gibt es
  `freibestandLaden` neben `freiJeKontoLaden`: wer mehr als `frei` zeigt, rechnet aus demselben
  Lesen weiter.
- **Eine Buchung in einer Liste ist eine `Kurzzeile`** (`buchung/kurzzeile.ts`), nicht die
  ganze Buchung: wer etwas mit ihr tut, schickt ihre Kennung (`buchungenAbhaken`, `kategorieSetzen`), und der
  Ort der Daten liest den frischen Stand.

**Eine Liste kommt seitenweise**: gefiltert und gerechnet wird über alle Zeilen, zurück kommt ein
Ausschnitt mit der Zahl aller Treffer. Die Seitenwahl (`seitenwahl.ts`) zählt Positionen, keine
Schlüssel; was das beim Nachladen heisst, steht dort. Was die ganze Liste meint, schreibt über sie
selbst: `inboxzeilen` für das Verbuchen, `inboxRestVerwerfen` mit dem Filter. Ein Zeitraum wird
geprüft, weil er im Server-Betrieb von aussen kommt.

**Ganz gibt es Bestand und Bereiche nur im Prozess** (`buchungsbestandLaden`, `uebersichtLaden`,
`budgetuebersichtLaden`, `ruecklagenLaden`, `vertraegeLaden`): für die Werkzeuge unter `/mcp`, nicht
für die Oberfläche und nicht über die Leitung (`adapters/leitung/aufrufe.ts`, je mit Grund). Die
Seiten rechnen mit denselben reinen Funktionen.

**Das Buchungsblatt fragt für EINE Zeile** (`buchungsdetailLaden`, zugeschnitten in
`buchungsbearbeitung.ts`): gerechnet wird über den Bestand (Dublettenverdacht, Einordnung,
Rücklagenwahl), zurück kommt, was diese Zeile betrifft, und was zur Wahl steht. Gelesen wird
gezielt, die Zeile, ihre Beine, ihre Belege und deren Umfeld, über kleine Ports (`BelegeImUmfeld`,
`LaeufeNachId` … in `ports.ts`, „Gezielt lesen") statt über `alle()`. Das Umfeld ist, was die
Dublettenprüfung über diese Belege liest: dasselbe Konto bei gleichem Betrag und dieselbe
Quellzeile auf jedem Konto. Der Anlass ist der Server, wo jede Frage nach einem Schreiben kalt
liest. Dass es dasselbe ergibt, hält `src/adapters/buchungsdetailGezielt.test.ts` fest.

**Ein Lesen schreibt nicht** (seit 2026-12-07). Fehlende Erkennungsregeln nachzuziehen und
die Vertragszuordnungen abzugleichen ist deshalb nicht Sache von `vertraegeLaden`, sondern
jedes Schreibwegs, der ändert, was eine Zuordnung entscheidet (`vertraegePflegen`; welche,
steht in `src/core/vertraege/CLAUDE.md`, „Wann gepflegt wird"). Ein Use-Case, der lädt, hat
keinen Grund, vorher etwas in Ordnung zu bringen: was er vorfindet, hat der letzte
Schreibweg hinterlassen.

**Und ein Schreibweg an einzelnen Buchungen pflegt nur sie** (seit 2026-12-13,
`buchungenPflegen`): dieselbe Regel wie der volle Lauf, nur über die Buchungen, die er
berührt hat, gelesen über kleine Ports nach Id (`BuchungenNachId`, `BelegeNachBuchung`,
`ZuordnungenNachBuchung` in `ports.ts`) statt über `alle()`. Der Anlass ist der Server: dort
liest ein voller Lauf nach jedem Schreiben den ganzen Bestand kalt. Warum gezielt dasselbe
ergibt und welche Wege voll bleiben, steht in `src/core/vertraege/CLAUDE.md`, „Wann
gepflegt wird".

**Eine Erkennungsregel zeigt ihre Treffer vor dem Speichern** (`erkennungsprobeLaden`, die jüngsten
`ERKENNUNGSPROBE_HOECHSTENS` mit der Zahl aller), Vorschläge kommen seitenweise
(`zuordnungsvorschlaegeLaden`).

**Das Training fragt seit 2026-12-07 je Karte nach** (`klassifikator/trainingssichten.ts`):
`materialsicht` (die Zahlen über das Material), `wortausschnitt` (eine Seite des
Wortbestands, Filter und Sortierung geprüft, weil sie im Server-Betrieb von aussen kommen),
`modellzustandsicht` und `laufzeilen` (ohne Gewichte und Vorhersagen), `trainingssicht`
(Matrix, die häufigsten `PAARE_HOECHSTENS` Paare, der Vergleich mit höchstens
`GEKIPPT_HOECHSTENS` Zeilen) und `verwechslungszeilen` (die Fehlgriffe eines Paars, aus dem
`Pruefbefund` des jüngsten Trainings). Der Abgleich liefert `abgleichsvorschau` mit einer
Kennung über den Inhalt des Plans (`planKennung`); `abgleichUebernehmen` rechnet den Plan neu
und schreibt nur, wenn die Kennung noch stimmt.

## Die Änderungsmeldung

**Jeder Schreibaufruf sagt, was er geändert hat** (seit Leitung 11,
`aenderungsmeldung.ts`): die Buchungen und ihre Konten, wie weit die Änderung an ihnen reicht
(`zeile` < `einordnung` < `lage`) und die übrigen Bereiche, benannt nach der Rangfolge. Dazu
`betrifft`, mit dem eine Seite die Meldung gegen das hält, was sie zeigt. Hier liegen nur Form und Vergleich, beides wertfrei — **entstehen** tut die
Meldung am Ort der Daten, in `adapters/dienste.ts` an den Ports, über die ein Weg schreibt
(`adapters/aenderungen.ts`). Ein Use-Case muss dafür nichts zurückgeben, und die
Rückgabewerte der Schreibaufrufe bleiben, wie sie waren.

Warum eine Stufe statt einer Liste von Feldern: kein Bildschirm braucht mehr, um zu
entscheiden, ob er neu fragt, und eine Meldung mit jedem Feld wäre eine zweite Fassung des
Bestands über die Leitung. Ob eine geänderte Zeile noch zu einem Filter passt, sagt sie
bewusst nicht — das entscheidet, wer filtert.

## Ports

Ein Port ist ein Interface in `ports.ts`, seine Umsetzung liegt in
`adapters/persistence/`. Use-Cases nehmen Ports als Parameter — nie ein Repository direkt.
Zusammengebunden wird beides in `adapters/dienste.ts`, nicht hier: `application/` weiß
nichts von SQLite.
