# Budgets

Gilt für Budgets in Kern, Anwendung und Oberfläche. Was überall gilt, steht in der `CLAUDE.md` des Projekts.

## Budgets kennen Rücklagen — nicht umgekehrt

Seit 2026-11-16 eine Modulgrenze (`src/architektur.test.ts`, „Modulgrenzen"): Code unter
`budgets/` darf aus `ruecklagen/` importieren, Code unter `ruecklagen/` nie aus `budgets/`,
in keiner der drei Schichten. Ein Budget zählt „ohne die Rücklage auf seiner
Unterkategorie" und muss von ihr wissen; eine Rücklage braucht für ihren Stand kein Budget.

Was beide gegeneinander abwägt, steht direkt in `src/core/` bzw. `src/application/` und gehört keinem: wer einen Anteil
trägt (`core/zustaendigkeit.ts` samt `Zustaendigkeitssicht` und `getrageneBuchungen`), die
Form eines Monats im Verlauf (`core/fortschreibung.ts`). Wer hier etwas baut, das auch eine
Rücklage braucht, legt es dorthin — nicht hierher, sonst holt die Rücklage es hier ab.

## Zwei Arten: monatlich und mit Übertrag

Ein Budget ist ein Betrag je Monat für eine Kategorie (`Budgetart` in
`core/budgets/budget.ts`). Welche Art gilt, ist eine Frage an einen MONAT, denn sie darf
wechseln (unten, „Die Art wechselt ab einem Monat"):

| Art | was mit dem Rest geschieht | wofür | Rechnung |
|---|---|---|---|
| `monatlich` | verfällt zum Ersten | laufende Ausgaben (Lebensmittel, Tanken) | `budget.ts`, `budgetverlauf.ts` |
| `uebertrag` | geht in den nächsten Monat mit | Unregelmässiges (Reparaturen) | `uebertrag.ts` |

Beispiel für das zweite: 50 im Monat für Reparaturen. Was im März nicht gebraucht wird,
steht im April noch da; eine Rechnung über 400 im Juli zehrt auf, was sich angesammelt
hat, und nur was darüber hinausgeht, kostet den Juli zusätzlich. In der Oberfläche heisst
es **„Budget mit Übertrag"** — das Wort kommt aus dem Haushaltsrecht (ein nicht
verbrauchter Rest wird übertragen statt zu verfallen).

**Es ist ein eigenes Ding mit eigener Speicherung und eigener Rechnung** (seit Migration
90). Seine Geschichte erklärt die Namen, die im Code noch vorkommen:

| bis | war es |
|---|---|
| Migration 81 | ein Budget der Art `aufbauend` |
| Migration 90 | eine Rücklage der Sorte `fortlaufend` („läuft weiter"), seit 2026-11-30 in der Oberfläche schon wieder bei den Budgets |
| heute | ein Budget der Art `uebertrag` |

Es in der Oberfläche Budget zu nennen und als Rücklage zu speichern und zu rechnen, geht
nicht gut aus: zwei Bereiche zählen dann dieselbe Sache, und jede Summe muss wissen, ob sie
sie mitnimmt. Deshalb die Trennung: der Bereich Rücklagen kennt nur, was abgeschlossen wird.

Die Rechnung (`uebertrag.ts`), klein, weil es keine Zyklen gibt:

    zugeführt bis M = schon Angespartes + Σ Beträge vom ersten Monat bis M
    Stand          = zugeführt bis zum laufenden Monat − Ausgaben bis zu dessen Ende
    Kosten bis M   = max(zugeführt bis M, Ausgaben bis Ende M)

Ein Monat kostet die Differenz zum Vormonat: reicht es, den Betrag; wird überzogen, den
Betrag plus das Ungedeckte; solange es danach im Minus steht, nichts. Das ist die Regel
des aufbauenden Budgets von vor Migration 81; `uebertrag.test.ts` hält sie gegen eine
Abschrift der Rechnung von damals, `src/umstellungsprobe.test.ts` an ganzen Beständen.

Was daran Entscheidung ist:

- **Es steht in der Ergebnisrechnung in der Zeile der Budgets** (`laufend`), mit seinem
  Betrag als Kosten; was daraus bezahlt wurde, steht am Posten (`entnahme`) und in der
  Überleitung. „Was der Alltag übrig lässt" ist um seine Kosten kleiner, und die Sparquote
  zählt es nicht als Zurückgelegtes.
- **An seiner Kategorie trägt es, wie jedes Budget** (`core/zustaendigkeit.ts`, Art
  `uebertrag`). Hängt dort auch eine Rücklage, findet sie nur, was ihr ausdrücklich
  zugeordnet ist. Auf eine Zuordnung wartet an der Kategorie eines Budgets keine Buchung.
- **`traegtAb`: ein neu angelegtes trägt erst ab seinem Start.** Was davor auf der
  Kategorie lag, zählt es nicht in seinen Stand; trüge es die Ausgabe trotzdem, hätte sie
  nie etwas gekostet. Die früheren aufbauenden haben kein `traegtAb` und tragen zu jedem
  Datum — der bekannte Befund aus ADR-0006 wird für sie nachgebildet, nicht behoben.
- **Ein Konto darf fehlen**, anders als beim monatlichen: dann ist sein Stand reine
  Rechnung. Mit Konto beansprucht es dort, was sich angesammelt hat
  (`uebertragAnsprueche`), und teilt sich den Kontostand mit den Rücklagen
  (`application/kontobelegung.ts`). Beides zeigt die Karte „Wo das Geld der Budgets
  liegt" (unten).
- **Ein eigener Name ist die Ausnahme** (`Budget.bezeichnung`): ein Budget heisst wie
  seine Kategorie. Den Namen trägt nur eines, das ihn als Rücklage bekommen hat; Migration
  90 hat ihn überführt, neu vergeben wird keiner.
- **Der Balken liest sich bei beiden Arten gleich**: ganze Länge ist, was diesen Monat
  zur Verfügung steht, gefüllt das Ausgegebene. Mit Übertrag trennt ein Strich den
  Übertrag vom Betrag dieses Monats.
- **Was im Monat zurückkam, steht im Balken und daneben** (seit 2026-12-04), bei beiden
  Arten: `zurueck` am Monat, aus denselben getragenen Posten wie `verbraucht`
  (`budgetFortschreibung`, `uebertragFortschreibung`), als grünes Stück hinter der Füllung
  und als Text „zurück …". Das Stück ist auch im vollen und im überzogenen Balken zu
  sehen: dann ist die ganze Länge das Ausgegebene statt des Verfügbaren (der Satz
  darüber gilt dort nicht, `adapters/ui/bausteine/CoverageTrack.tsx`). Im Verlauf steht
  es über dem Balken des Monats. Der Verbrauch bleibt netto, und die Erstattung zählt in
  ihrem eigenen Monat — Regel und Begründung in `../buchung/CLAUDE.md`. Dasselbe zeigen
  die Karte „Budgets" der Übersicht, der Posten eines monatlichen Budgets in den
  Monatskarten (`zurueck` am `ErgebnisPosten`) und die Monatszeile des Verlaufs.
- **Die Kennzahl „Auslastung" und die Budgettreue der Analyse bleiben bei den
  monatlichen**: ein Übertrag ist kein Rahmen dieses Monats. Die Auslastung wird nie
  negativ; kam unterm Strich mehr zurück als ausgegeben wurde, heisst die Kennzahl
  daneben „Zurück" statt „Verbraucht".

| | wo |
|---|---|
| Stand je Budget (`Uebertragstand`: Übertrag + Betrag − Ausgaben = Rest) | `uebertragstaende` in `application/budgets/budgetsichten.ts` |
| Träger in der Liste (`Zeilentraeger`, Art `uebertrag`) | `kategoriezeilen`, ebenda |
| Anlegen, Ändern, Löschen | `budgetAnlegen` mit `art`, `budgetBetragLoeschen`, `budgetLoeschen` — dieselben Use-Cases wie beim monatlichen |
| Anlegen und Ändern in der neuen Oberfläche: Kennung und Änderung, auch die Art ab einem Monat; eine neue Kategorie in derselben Transaktion | `budgetErstellen`, `budgetAendern` in `application/budgets/budgetPflege.ts` |
| Zeile, Dialog, Verlauf | `ui/budgets/` (`Listenbudget` fasst beide Arten) |
| Wo sein Geld liegt (`Budgetbelegung`) | `budgetbelegung` in `application/budgets/budgetbelegung.ts`, am `Budgetbereich` als `belegung` |

### Die Art wechselt ab einem Monat (seit 2026-12-23, Migration 98)

Bis dahin stand sie mit dem Anlegen fest, weil ein Wechsel vergangene Monate umgerechnet
hätte. Das tut er nicht mehr: er gilt ab einem Monat, auch einem vergangenen, und davor
bleibt jeder Monat, wie er war. `Budget.art` sagt nur noch, womit das Budget BEGONNEN hat, die
Wechsel stehen als Reihe daneben (`artwechsel`, Tabelle `budget_artwechsel`). **Was in einem
Monat gilt, beantwortet nur `artIm`** — ein Blick auf `b.art` stimmt für jedes Budget, das nie
gewechselt hat, und wird erst am ersten anderen falsch; deshalb weist ihn
`src/architektur.test.ts` ab („Die Art eines Budgets"). Die Reihe trägt nur die Wechsel und
nicht auch den Anfang: der stünde sonst zweimal da.

| Wechsel ab M, 50 im Monat | bis M−1 | ab M |
|---|---|---|
| Jeden Monat neu → Sammelt sich an | kostet, was ausgegeben wurde | sammelt ab null: jeder Monat kostet 50 und das Ungedeckte |
| Sammelt sich an → Jeden Monat neu | kostet 50 und das Ungedeckte | kostet, was ausgegeben wird |

- **Der Weg vom Sammeln weg ist, was bei der Rücklage das Abschliessen ist**
  (`../ruecklagen/CLAUDE.md`): was angespart war, ist frei — nur auf dem Konto, ohne Posten in
  der Ergebnisrechnung. Die 50 je Monat bleiben Kosten ihrer Monate, und eine Ausgabe ab M
  kostet ihren Monat, denn sie wird nicht mehr daraus bezahlt. Ein Minus hat seinen Monat
  schon gekostet.
- **Wer wieder sammelt, fängt bei null an.** Das Freigewordene kommt nicht zurück.
- **Ein Wechsel ab M nimmt spätere Wechsel weg** (`mitArtAb`): „ab" heisst von da an. Bei den
  Beträgen gilt dagegen der nächste Eintrag weiter, und die Maske sagt es: eine Reihe von
  Beträgen ist Planung, ein zweiter Wechsel der Art die Ausnahme.
- **Nicht vor dem Beginn eines Budgets, das mit Übertrag begonnen hat** (`budget.vorBeginn`,
  auch für den Betrag): dort sammelt es nicht, und die Änderung bliebe ohne Wirkung.

### Schon Angespartes (`anfangsbestand`, seit Migration 98)

Wer ein Budget überträgt, das ausserhalb der App längst läuft, sagt, seit wann und was beim
Start schon dalag. Beispiel: 50 im Monat seit März, 300 lagen schon da — im Juni sind es 500.
Es kostet keinen Monat und zählt im Stand ab dem Start, wie der `anfangsbestand` einer
Rücklage: er steht auf beiden Seiten der max-Regel, und eine Ausgabe kostet erst, was über ihn
und die Beträge hinausgeht. Er gehört zum ersten Sammeln; wird das Budget schon in seinem
ersten Monat monatlich, ruht er. Eingetragen wird er nur beim Anlegen.

### Wo das Geld der Budgets liegt (seit 2026-12-01)

Die Karte unter Liste und Verlauf (`ui/budgets/BudgetbelegungKarte`) zeigt je Konto, auf
dem ein Budget mit Übertrag etwas beansprucht, die Belegung dieses Kontos — Ansprüche,
gedeckt, Stand, gebunden, frei. Das Gegenstück zu „Wo das Geld liegt" im Bereich Rücklagen.
Vier Dinge daran sind Entscheidung:

- **Dieselbe Sicht wie „Gebunden auf …" im Kontoauszug** (`belegungssicht`), mit
  derselben Tabelle (`ui/bausteine/BelegungTabelle`). Eine Rücklage auf demselben Konto
  steht deshalb mit dabei: sie teilt sich den Stand mit dem Budget, und ohne sie ginge
  „frei" nicht auf. Dass beide Bereiche für ein geteiltes Konto dieselben Zahlen zeigen,
  hält `application/budgets/budgetbelegung.test.ts` fest.
- **Nur Konten mit dem Anspruch eines Budgets.** Ein Budget, dessen Stand null oder im
  Minus ist, beansprucht nichts; ein monatliches nie. Ohne ein Budget mit Übertrag gibt
  es die Karte nicht.
- **Ein Budget ohne Konto steht in EINEM Satz am Ende**, mit Namen: sein Stand ist reine
  Rechnung und wird gegen keinen Kontostand gehalten. Kein eigener Abschnitt mit Tabelle
  wie bei den Rücklagen: ausser dem Namen gäbe es darin nichts zu zeigen.
- **Auf einem liquiden Konto steht die Einschränkung zum Tagesstand dabei** — wogegen
  gemessen wird und warum das auf einem Girokonto nur für heute gilt
  (`../konten/CLAUDE.md`, „Was die Belegung dazusagt").

Dass der Bereich sonst keine Rücklage nennt (unten, „Es ist trotzdem eine
Budgetübersicht"), gilt für die LISTE: sie fragt, was gegen ein Budget zählt. Diese Karte
fragt, wo Geld liegt, und dort ist die Rücklage auf demselben Konto keine Auskunft über
Rücklagen, sondern der Grund, warum das Budget nicht voll gedeckt ist.

**Migration 90** hat überführt, was ein Budget sein kann: jede laufende Rücklage der
Sorte `fortlaufend` mit Kategorie und freier Rate, an deren Kategorie kein Budget und
keine frühere solche hing — mit derselben Id, dem Beginn als Start, der Ratenreihe als
Betragsreihe, `findet_ab` als `traegt_ab`. Eine Zuordnung zu ihr sagt seither „keine
Rücklage" (der Anteil geht an den Rücklagen vorbei zum Budget). Was kein Budget sein kann
(mit Ziel, eine zweite an derselben Kategorie, eine neben einem Budget), ist eine
Rücklage geblieben, die abgeschlossen wird.

**Was die Trennung in anderen Bereichen geändert hat:**

- Die Kennzahlen des Bereichs Rücklagen (Soll, Deckung, Bedarf, Tacho, Eingänge) zählen
  es nicht mehr. „Wo das Geld liegt" zeigt es nur noch auf einem Konto, auf dem auch eine
  Rücklage etwas beansprucht — dort mit seinem Namen, weil sich beide das Geld teilen.
- Die Karte „Budgets" der Übersicht zeigt es unter den monatlichen, mit dem Rest gegen
  Übertrag plus Monatsbetrag.
- Der Monatsausblick führt es in seiner eigenen Zeile (`budgetsAufbauend`, die ID ist ein
  Schlüssel).

Zwei weitere Folgen der beiden Arten:

- **An einer Kategorie hängt ein Budget oder eine Rücklage, nicht beides**:
  `budgetAnlegen` weist ein NEUES Budget an der Kategorie einer Rücklage ab
  (`budget.kategorieHatRuecklage`), umgekehrt `ruecklage.kategorieHatBudget`. Ein Altfall
  bleibt stehen, und dort gewinnt das Budget.
- **Die Verschachtelung gilt für beide Arten und gegen Rücklagen** (unten): was unter
  einem Budget einen eigenen Träger hat, nimmt ihm seine Buchungen ab (`zustaendigkeit`).
  Die Übersicht nennt eine Rücklage darunter an der Zeile des Budgets („ohne Rücklage
  Urlaub", `abgezogen` am `Budgetstand`). Der Bereich Budgets nennt am Dach nur die
  KATEGORIE, die es nicht trägt („ohne Urlaub"), und zeigt ein Budget darunter als eigene
  Zeile — eine Rücklage nennt er nicht (unten).

## Die Liste zeigt Kategorien, nicht Budgets (seit 2026-11-29)

Die Zeilen des Bereichs sind ALLE Ausgabenkategorien in Baumordnung, und an jeder steht,
welches Budget sie trägt (monatlich oder mit Übertrag) oder dass keines gilt
(`kategoriezeilen` in `application/budgets/budgetsichten.ts`, gezeichnet von
`ui/budgets/KategorienListe.tsx`). Wären die Budgets die Zeilen und was ein Dach nicht trägt
ein Halbsatz daran, liesse sich nicht ablesen, welche Kategorie wohin gehört und wofür gar
nichts gilt.

**Es ist trotzdem eine Budgetübersicht, keine Kategorienübersicht** (seit 2026-12-01):
geplant wird hier ein Budget anhand der Kategorien. Der ganze Aufwand der Kategorie mit
einem „davon Vertrag" darunter oder eine Rücklage als Träger in der Zeile beantworteten „was
ist auf dieser Kategorie los" — eine Frage der Analyse. Wer ein Budget plant, braucht die
Zahl, gegen die es zählt, und eine Summe mit einem Abzug daneben muss er erst umrechnen.

Daraus folgt für alles, was der Bereich neben einem Budget zeigt:

- **Eine Zahl ist, was gegen ein Budget zählt oder zählen WÜRDE** (`budgetwirksam` am
  `Kategorientraeger`, `core/zustaendigkeit.ts`): Aufwand ohne Vertragsraten, ohne das,
  was eine Rücklage trägt (über ihre Kategorie, per Zuordnung, als Kauf eines
  Wertverlusts, wartend auf eine Zuordnung), und ohne das, was von Hand aus den Budgets
  genommen ist (`budgetrelevant`). An einer Zeile mit Budget ist das sein Verbrauch samt
  dem der Budgets darunter; an einer ohne die Zahl, die ein dort angelegtes Budget zeigte.
- **Verträge und Rücklagen kommen nicht als Betrag vor** — weder als Zahl noch als Pille,
  Spalte oder Filter. Die Kategorie einer Rücklage steht da wie jede ohne Budget, und nur
  der Knopf zum Anlegen fehlt dort (`anlegbar`), weil `budgetAnlegen` es abwiese. **Seit
  2026-12-04 nennt die Zeile den Grund:** an der Stelle von „kein Budget" steht „Rücklage:
  <Name>" (`Kategoriezeile.ruecklage`), und ein Klick führt in den Bereich Rücklagen.
  Ohne den Namen stünde dort ein „kein Budget" ohne Knopf, und man müsste raten, warum. Das
  Budget darf die Rücklage kennen (Rang 8 über 7); der Name ist eine Auskunft, die Zahl der
  Zeile ändert er nicht, und die Rücklage selbst nennt kein Budget.
- **Dasselbe gilt für die beiden Vorschlagskarten**: „bisher / Monat" ist der Betrag ohne
  Vertragsraten (`steuerbar` am Vorschlag), eine Spalte „davon Vertrag" gibt es nicht.
  Der Vorschlag selbst rechnet wie zuvor.
- **Zwei Stellen bleiben, und beide sind Einschränkungen, keine Auskunft über Verträge
  oder Rücklagen:** der Untertitel der Karte sagt, WAS die Zahlen zählen, und „ohne …" am
  Dach nennt die Kategorien, die es nicht trägt. Ohne die zweite wäre der Verbrauch eines
  Dachs kleiner als die Zahlen der Zeilen unter ihm, und nichts sagte warum.

Drei Dinge an der Liste sind Entscheidung:

- **Der Träger kommt aus der einen `zustaendigkeit`**, nicht aus einer zweiten Regel:
  `kategorientraeger` (`core/zustaendigkeit.ts`) fragt sie mit einer Buchung, die es nicht
  gibt, damit keine Zuordnung und kein Kauf greift. So sagt die Liste dasselbe wie die
  Rechnung — auch beim Fundfenster einer Rücklage, die dem Dach ihre Kategorie abnimmt.
- **„Zählt" und „getragen" sind zwei Zahlen.** Die erste ist, was auf der Kategorie samt
  allem darunter gegen ein Budget zählt; getragen ist der Teil, den das Budget DIESER
  Zeile nimmt. Sie unterscheiden sich nur, wo darunter ein eigenes Budget hängt — dann
  steht „davon in diesem Budget" an der Zeile.
- **Die Linie am Rand ist Zeichnung**, sie folgt aus der Reihenfolge der sichtbaren
  Zeilen und liegt deshalb in der Oberfläche. Was eine Zeile trägt, entscheidet sie nicht.
  **Sie ist das einzige Zeichen dafür, was zusammengehört.** Der Zeiger hebt die Zeilen
  eines Budgets nicht zusätzlich hervor: beim langsamen Überfahren wechselt das von Zeile zu
  Zeile, mehrere Hauptkategorien wirken zugleich markiert, und die Liste wird unruhiger
  statt klarer.

Der leere Bereich (kein einziges Budget) zeigt weiter den Einstieg und nicht die Liste.

## `budgetrelevant` — die eine Ausgabe, die kein Budget messen soll

Eine Spalte an `ist_buchung`, Vorgabe 1. Sie beschreibt — wie `zu_pruefen` — keine Tatsache
über die Zahlung, sondern eine Entscheidung darüber, wie sie ausgewertet wird; niemand
leitet sie aus den Daten ab.

Der Fall ist die teure Anschaffung, für die jahrelang zurückgelegt wurde. Sie ist eine echte
Ausgabe, aber keine, an der sich ein Monatsrahmen messen lassen müsste: sie spränge jeden,
und der überzogene Rahmen sagte danach nichts mehr über das Verhalten aus, das er steuern
soll. Gesetzt wird sie beim **Ausbuchen einer Rücklage** (die Verknüpfung leistet beides)
oder von Hand.

**Positiv benannt und mit Vorgabe 1**, beides mit Grund: ein `nicht_budgetrelevant` wäre
beim Lesen eine doppelte Verneinung und fiele in einem `WHERE` irgendwann falsch aus; und
ein fehlender Wert muss JA heissen, sonst fiele mit der Einführung der Spalte der ganze
Altbestand aus jedem Budget und die Rahmen sähen über Nacht grosszügig aus.

Wer sie auswertet, muss sie an **beiden** Stellen auswerten: im Verbrauch
(`budgetBuchungen`) und im Vorschlag (`ausgabenvorschlaege`). Nur im Verbrauch hiesse, einen
Rahmen vorzuschlagen, gegen den die Buchung anschliessend nicht zählt.

## Vorschläge: zwei Karten, EINE Einstufung

Aus den bisherigen Ausgaben stuft `core/budgets/ausgabenvorschlaege.ts` jede Hauptkategorie ein:
Ausgaben in genug Monaten → ein **monatliches Budget** (Median), nur selten, dann viel →
ein **Budget mit Übertrag** (Durchschnitt über alle beobachteten Monate). Heraus kommen
zwei Listen mit eigenen Typen (`Budgetvorschlag`, `Uebertragvorschlag`), und der Bereich
Budgets zeigt beide in ZWEI Karten untereinander (`ui/budgets/UebertragVorschlaege` für
die zweite). Die Regel dahinter: ein Vorschlag steht in dem Bereich, in dem sein Ergebnis
steht. Sonst öffnet er den Dialog eines anderen, und wer ein Budget erwartet, findet das
Ergebnis woanders.

Drei Dinge daran sind Entscheidung:

- **Die Einstufung bleibt eine Rechnung** (`core/budgets/ausgabenvorschlaege.ts`,
  geladen in `application/budgets/ausgabenvorschlaege.ts`). Sie liegt hier und nicht direkt
  im Ordner der Schicht, weil beide Listen Budgets vorschlagen. Zwei Funktionen mit je einer
  Hälfte der Schwelle könnten auseinanderlaufen, und eine Kategorie stünde in beiden Karten
  oder in keiner.
- **Die Zahlen sind dieselben wie vorher**: dieselbe Kategorie bekommt denselben Betrag,
  nur im richtigen Bereich (`ausgabenvorschlaege.test.ts`).
- **Der Merkzettel ist je Karte getrennt** — mit einer Ausnahme: die Karte für
  Unregelmässiges liest den alten Schlüssel `budgetvorschlag.ignoriert` mit, weil darin auch Rücklagen
  stehen können, die vor der Trennung über „kein Budget" verworfen wurden. Geschrieben
  wird dort nur `ruecklagenvorschlag.ignoriert`. Eine Migration braucht es nicht.

**Wer selbst ein Budget anlegt, bekommt dieselbe Einstufung für seine Kategorie**
(`ausgabenvorschlagFuer`, neue Oberfläche): sie steht dabei als Hauptkategorie, mit genau den
Kategorien, die ein Budget dort trüge. Die Untergrenzen für einen Vorschlag gelten dann nicht.
Das Konto ist das, von dem sie im letzten Jahr am häufigsten bezahlt wurde (`ueblichesKonto`).

## Der Budgetbetrag ist eine Reihe, kein Wert

`budget_betrag` hält je Budget die Beträge mit dem **Monat, ab dem sie gelten**. Ein Budget
ohne Zeile dort ist keins — die letzte Version lässt sich nicht löschen, nur das ganze
Budget.

Der Grund ist derselbe wie beim Beleg: **eine Änderung darf die Vergangenheit nicht
umschreiben.** Stünde der Betrag als Spalte an `budget`, sähe, wer im August von 400 auf 450
geht, rückwirkend jeden Monat mit 450 geplant — nicht mehr feststellbar, wogegen er damals
gemessen hat. Bei einem Budget mit Übertrag rechnete das zusätzlich alles Angesammelte neu;
es summiert deshalb über die Reihe (`uebertragZugefuehrtBis`).

**MONAT und nicht Datum.** Ein Budget ist eine Monatsgrösse; ein Wechsel mitten im Monat
müsste anteilig gerechnet werden, und dafür gibt es keinen fachlichen Grund. Geändert wird
zum Ersten.

Wer den Betrag eines Monats braucht, fragt `betragImMonat` — **nie `betraege[0]` und nie den
letzten Eintrag.** Vor der ersten Version ist er 0, nicht der erste Betrag: da war nichts
geplant, und einen Rahmen rückwirkend anzunehmen hiesse, eine Planung zu erfinden, die es
nie gab. Aus demselben Grund summiert die Ratenreihe einer Rücklage über die Monate,
statt zu multiplizieren (`ratenBis` in `../ruecklagen/topf.ts`).

**Wann die erste Version anfängt, sagt beim Anlegen der Nutzer.** Der Dialog zeigt seit
2026-09-13 ein Feld „Gilt ab", vorbelegt mit dem laufenden Monat. Begänne ein Budget
zwangsläufig im laufenden Monat, sähe, wer eines für etwas anlegt, das seit dem Frühjahr
läuft, jeden Monat davor mit Rahmen 0 und in der Auswertung lauter Überziehungen, die nie
welche waren.

Das widerspricht der 0 oben nicht, sondern schärft sie: **eine Angabe ist keine Annahme.**
Rückwirkend von selbst zu füllen — etwa ab der ersten Buchung — bliebe verboten; der Monat
kommt von jemandem, der ihn hinschreibt.

Beim BEARBEITEN steht das Feld in der alten Oberfläche nicht da: ab wann ein GEÄNDERTER
Betrag gilt, sagt die Betragsreihe darüber. Die neue hat EIN „Gilt ab" für Betrag und Art.
Dieselbe Form hat seit Paket 4 die Ratenreihe einer Rücklage im
Dialog der Rücklage.

## Ein Dach gilt für alles ausser seinen Unterbudgets

Seit 2026-11-09 gilt: „Mobilität" mit 50 €, darunter „Tanken" mit 100 € heisst 50 €
für alles in Mobilität ausser Tanken, und 100 € fürs Tanken. Zwei Rahmen, zusammen 150 € im
Monat. Das Unterbudget nimmt dem Dach seine Kategorien weg (`budgetKategorien`, nur für den
Verbrauch) und sonst nichts.

Seinen BETRAG zieht es nicht vom Dach ab, als wäre das Dach ein Rahmen, der sich auf seine
Teile verteilt: bekäme das Kind mehr als das Dach, liefe dessen Rate ins Minus. Wer eine
Aufteilung EINES Rahmens braucht, baut sie als eigene Funktion — nicht als stille
Verrechnung in der Rate.
