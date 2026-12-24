# `application/` — Use-Cases und Ports

Diese Schicht **orchestriert**: sie holt über Ports, ruft den Kern, schreibt zurück. Sie
enthält selbst **keine Geschäftslogik** — wer hier rechnet oder entscheidet, hat eine Regel
am Kern vorbeigebaut, und der nächste Aufrufer erfindet sie neu.

`application` kennt nur `core`, nie einen Adapter. Geprüft in `src/architektur.test.ts`.

## Was hierher gehört — auch beim Lesen

**Alles, was AUSWÄHLT oder RECHNET.** Welche Buchungen zu einem Budget zählen, was im
Register steht, wie der Monat aussieht: das sind Entscheidungen, und Entscheidungen liegen
hinter einem Use-Case. Auch beim reinen Lesen. Ein Screen bekommt **fertige Sichten, keine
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
fragt er mit einem eigenen kleinen Use-Case nach (`budgetmonatLaden`, `ruecklageVerlaufLaden`
…). Die Regel und ihre Altlast stehen in `adapters/ui/CLAUDE.md`, „Die Oberfläche zeigt nur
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
der Buchungsdialog und die Spalte „Einordnung" des Kontoauszugs zeigen, zieht Verträge,
Rücklagen und Budgets zusammen, die alle über der Buchung liegen — in `buchung/` kannte
ein Bereich seine höheren, gegen die Rangfolge. Ebenso die Sichten des Kontoauszugs:
`kontensichten.ts` (Konto, Belege, Bankverbindung, Dubletten, Buchungen, Depot, Verträge,
Rücklagen), `herkunftsicht.ts` (Konto, Belege und ob ihre Buchung noch steht — auch die
Bankzugänge zeigen sie, die unter der Buchung liegen) und `kontobelegung.ts` (Kontostand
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

**Die Seiten der neuen Oberfläche: je Seite EIN Aufruf, und er trägt nur, was dort steht**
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
| `budgetdetails` | ebenda | die Budgets eines Monats, alle monatlichen zusammen über sechs Monate |
| `budgetblatt` | ebenda | ein Budget: Stand, Buchungen des Monats, Verlauf, Beträge |
| `budgetwahl`, `budgetannahme` | ebenda | das Formular „Neues Budget": was zur Wahl steht, und was sich aus einer Kategorie annehmen lässt |
| `ruecklagenseite` | `ruecklagen/ruecklagenseiten.ts` | jede Rücklage mit Stand, Ziel und was fehlt, die zwei Summen, was auf eine Zuordnung wartet |
| `ruecklagendetails` | ebenda | die Rücklagen je Art, alle zusammen über sechs Monate, was diesen Monat eingegangen ist |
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
| `entwuerfe` | `entwuerfe.ts` | was eine Datei brachte und noch nicht verbucht ist, seitenweise; dieselbe Auswahl wie die Inbox |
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

**Kontoauszug und Herkunft liefern seit 2026-12-07 Seiten** (`kontoauszugLaden`,
`herkunftszeilenLaden`, `herkunftslaeufeLaden`): gefiltert und gerechnet wird über alle
Zeilen des Kontos, auch der laufende Saldo, und zurück kommt ein Ausschnitt mit der Zahl
aller Treffer. Die Seitenwahl (`seitenwahl.ts`) zählt Positionen, keine Schlüssel; was das
beim Nachladen heisst, steht dort. Eine Zeile (`Registerzeile`) trägt seit Leitung 9 jedes
Feld nur einmal: die Buchung (ganz, weil die Sammelbearbeitung sie zurückschreibt), den
laufenden Saldo, `zukuenftig` und was der Kontoauszug daneben zeigt; den Verwendungszweck
liest nur die Suche, er bleibt in dieser Schicht. `kontoauszugzeilenLaden` liefert einzelne
Zeilen unter dem Filter des Bildschirms, je mit ihrer Stelle unter den Treffern, und den Kopf
der Liste (seit Leitung 11) — für den Bildschirm, der nach einer Änderung an Zeilen nur diese
austauscht. Der Filter kommt mit, damit die Oberfläche nicht selbst entscheidet, ob eine
Zeile nach der neuen Kategorie oder Notiz noch passt; Seite und Zeilen rechnen Treffer und
Kopf mit denselben Funktionen (`trefferVon`, `kopfVon`). `kontenLaden` trägt nur noch die Kontoliste, und seit
Leitung 10 nur, was sie zeigt; je Konto rechnet es über dessen Buchungen und Anker, einmal
gebündelt (`buchungenJeKonto`, `ankerJeKonto`) statt je Konto und Regel über den Bestand.
Vormerkungen und Depot des gewählten Kontos liefert `kontodetailLaden`, Lücken und
Anfangsbestandsvorschlag der Abgleich. Den Dublettenverdacht rechnet der Kontoauszug nur
für die Buchungen des Kontos (`ledgerVerdacht` mit `nurFuer`, dasselbe Urteil, siehe
dort). Den ganzen
Buchungsbestand gibt es als `buchungsbestandLaden` — für die Werkzeuge unter `/mcp` im
Prozess des Servers, nicht für die Oberfläche und nicht über die Leitung.

**Die Review-Inbox liefert seit 2026-12-07 Seiten** (`inboxLaden`, `weggelegteLaden`):
Stapel und Dublettenverdacht werden über die ganze Inbox gerechnet, die Begründung eines
Vorschlags des Modells nur für die Zeilen der Seite (die Quellen der Kette samt Modell
werden nur geladen, wenn die Seite einen solchen Vorschlag trägt). Was die ganze Inbox meint,
schreibt über sie selbst: `inboxzeilen` für das Verbuchen, `inboxRestVerwerfen` mit dem
Filter. `letzterBelegtagLaden` (`import/`) liefert den jüngsten Belegtag eines Kontos für
das Anlegen eines Online-Kontos, damit die Oberfläche dafür nicht jeden Beleg holt.

**Die Analyse fragt seit 2026-12-07 je Register nach** (`analysesichten.ts`, Abschnitt
„Die Nachfragen der Register"): `analyseverlaufLaden`, `analysebefundeLaden`,
`depotentwicklungLaden` … laden die Basis (`analyseLaden`) am Ort der Daten und rechnen mit
denselben reinen Funktionen wie vorher; zurück kommt nur das Register. Zwei Karten EINES
Registers kommen aus einer Nachfrage (Ausblick, Befunde), damit sie denselben Bestand
meinen. Ein Zeitraum und eine Berichtsart werden geprüft, weil sie im Server-Betrieb von
aussen kommen. Listen unter einer Auswertung kommen begrenzt (`buchungsausschnitt` in
`buchung/buchungszeile.ts`). Die Depots trennen Stand und Reihe: `depotsLaden` liefert den
Stand ohne Wertreihe (`Depotstand`, mit der Veränderung zum vorletzten Stichtag), die Reihe
bleibt in `Depotsicht` innerhalb dieser Schicht und geht nur als Ausschnitt im Fenster
hinaus (`depotentwicklungLaden`).

**Der Buchungsdialog fragt seit 2026-12-07 für EINE Zeile** (`buchungsdetailLaden` mit
Buchung und/oder Entwurf): gerechnet wird über den Bestand — Dublettenverdacht, Einordnung,
Rücklagenwahl —, zurück kommt nur, was diese Zeile betrifft, und die Auswahlen der Maske.
Die Gegenseiten einer Umbuchung liefert `buchung/gegenbeinkandidaten.ts`, nach Nähe sortiert
und mit Obergrenze; die Regeln dahinter (`passtAlsGegenbein`, `paarungsKandidaten`) bleiben,
wo sie waren.

**Kontoauszug und Buchungsdialog lesen gezielt** (seit 2026-12-13): `kontoauszugLaden` und
`kontoauszugzeilenLaden` die Buchungen des Kontos und das Umfeld ihrer Belege,
`buchungsdetailLaden` die Zeile, ihre Beine, ihre Belege und deren Umfeld — über kleine
Ports (`BuchungenNachKonto`, `BelegeImUmfeld`, `LaeufeNachId` … in `ports.ts`, „Gezielt
lesen") statt über `alle()`. Das Umfeld ist, was die Dublettenprüfung über diese Belege
liest: dasselbe Konto bei gleichem Betrag und dieselbe Quellzeile auf jedem Konto. Ganz
bleiben die Freigaben (wenige, von Hand gesetzt) und der Stammbestand, der nicht mit den
Buchungen wächst. Der Anlass ist der Server, wo jede Frage nach einem Schreiben kalt liest.
Dasselbe Ergebnis wie vorher hält `src/adapters/kontoauszugGezielt.test.ts` fest, auch
gegen die alte Rechnung des Dialogs. Den ganzen Bestand lesen weiter `kontenLaden`,
`dublettenvergleichLaden` und `buchungsbestandLaden`.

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

**Die Verträge fragen seit 2026-12-07 nach, was aufgeht** (`vertraege/vertragssichten.ts`,
Abschnitt „Die Nachfragen des Bildschirms"): `vertragszahlungenLaden` und
`zuordnungsvorschlaegeLaden` für einen Vertrag und eine Seite, `erkennungsprobeLaden` für eine
Regel (die jüngsten `ERKENNUNGSPROBE_HOECHSTENS` Treffer mit der Zahl aller),
`merkmalsvorschlagLaden` für einen Vertrag. `vertraegeLaden` trägt Zahlungen und Kandidaten
nur noch als Zahl. Die reinen Funktionen dahinter (`erkennungProbieren`,
`merkmaleVorschlagen`) holt die Oberfläche nicht mehr.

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
`betrifft` und `buchungslisteBetroffen`, mit denen ein Bildschirm die Meldung gegen das hält,
was er zeigt. Hier liegen nur Form und Vergleich, beides wertfrei — **entstehen** tut die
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
