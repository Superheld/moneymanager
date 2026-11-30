# Budgets

Gilt für Budgets in Kern, Anwendung und Oberfläche. Was überall gilt, steht in der `CLAUDE.md` des Projekts.

## Budgets kennen Rücklagen — nicht umgekehrt

Seit 2026-11-16 eine Modulgrenze (`src/architektur.test.ts`, „Modulgrenzen"): Code unter
`budgets/` darf aus `ruecklagen/` importieren, Code unter `ruecklagen/` nie aus `budgets/`,
in keiner der drei Schichten. Ein Budget zählt „ohne die Rücklage auf seiner
Unterkategorie" und muss von ihr wissen; eine Rücklage braucht für ihren Stand kein Budget.

Was beide gegeneinander abwägt, steht direkt in `src/core/` bzw. `src/application/` und gehört keinem: wer einen Anteil
trägt (`core/zustaendigkeit.ts` samt `Zustaendigkeitssicht` und `getrageneBuchungen`), die
Form eines Monats im Verlauf (`core/fortschreibung.ts`), der alte Merkzettel der
Vorschläge (`application/ausgabenvorschlaege.ts`). Wer hier etwas baut, das auch eine
Rücklage braucht, legt es dorthin — nicht hierher, sonst holt die Rücklage es hier ab.

## Ein Budget ist monatlich (seit Migration 81)

Ein Budget ist ein Rahmen für EINEN Monat; was übrig bleibt, verfällt zum Ersten. Bis
Migration 81 gab es eine zweite Art, `aufbauend`, deren Rest liegen blieb — für den Nutzer
dieselbe Sache wie eine Rücklage, und seit 2026-11-15 stand sie in der Oberfläche schon
dort. Mit Migration 81 ist sie auch im Modell eine Rücklage, die weiterläuft
(`../ruecklagen/CLAUDE.md`), mit derselben Id, ihrer Betragsreihe als Ratenreihe und dem
Namen ihrer Kategorie. Die Spalte `budget.art` bleibt im Schema; `BudgetRepository.alle()`
liest nur `monatlich` und meldet ein stehengebliebenes aufbauendes laut, statt es still
mitzurechnen.

Drei Folgen, die man kennen muss:

- **`budgetAnlegen` legt nur monatliche an.** Der Dialog fragt seit 2026-11-30 wieder
  nach der Sorte; „mit Übertrag" speichert er über `uebertragsbudgetSpeichern` als
  Rücklage (unten, „Das Budget mit Übertrag"). An einer Kategorie, an der
  schon ein Budget oder eine Rücklage hängt, schlägt er nichts vor — und `budgetAnlegen` weist ein NEUES Budget an der Kategorie einer
  Rücklage ab (`budget.kategorieHatRuecklage`, seit Paket 5 des Umbaus), wie umgekehrt
  `ruecklage.kategorieHatBudget`. Dort gewönne das Budget, und die Rücklage fände still
  nichts mehr. Ein Altfall bleibt stehen.
- **Die Verschachtelung gilt weiter** (unten) — auch gegen eine Rücklage: hängt eine
  unter einem Budget, nimmt sie ihm ihre Buchungen ab (`zustaendigkeit`). Sie steht nicht
  in derselben Liste wie das Budget, und dessen Verbrauch wäre kleiner als die Ausgaben
  seiner Kategorie, ohne dass man sähe warum; die Übersicht nennt sie deshalb an der Zeile
  des Budgets („ohne Rücklage Urlaub", `abgezogen` am `Budgetstand`, aus
  `herausgerechnet`), der Bereich Budgets zeigt sie als eigene Zeile (unten).
- **Der Einrichtungsschritt „Budgets" zählt die Budgets**, der Schritt „Rücklagen" die
  Rücklagen — die früheren aufbauenden eingeschlossen (`core/einrichtung.ts`).

## Das Budget mit Übertrag (seit 2026-11-30)

Ein Budget für Unregelmässiges — Reparaturen, 50 im Monat: was im März nicht gebraucht
wird, steht im April noch da. Für den Nutzer ist das ein Budget, nur eben nicht monatlich;
es steht deshalb im Bereich Budgets und heisst dort **„Budget mit Übertrag"**. Das Wort
kommt aus dem Haushaltsrecht (ein nicht verbrauchter Rest wird übertragen statt zu
verfallen); „aufbauend", wie es bis Migration 81 hiess, kommt nicht zurück.

**Umgezogen ist, wo es steht und wie es heisst — nicht, wie es gespeichert und gerechnet
wird.** Es bleibt die Rücklage, die weiterläuft (Sorte `fortlaufend`, Tabelle
`ruecklage`), mit derselben Regel für Stand, Kosten und Überziehen
(`../ruecklagen/CLAUDE.md`). Keine Migration, und kein vergangener Monat trägt eine
andere Zahl. Der Weg zurück ins alte Modell wäre die Umkehr von Migration 81 gewesen und
hätte in der Oberfläche nichts gebracht.

| | wo |
|---|---|
| Stand je Budget (`Uebertragstand`: Übertrag + Betrag − Ausgaben = Rest) | `uebertragstaende` in `application/budgets/budgetsichten.ts`, aus `ruecklagenFortschreibung` |
| Träger in der Liste (`Zeilentraeger`, Art `uebertrag`) | `kategoriezeilen`, ebenda |
| Anlegen, Ändern, Löschen | `application/budgets/uebertragsbudget.ts` — übersetzt nur in die Eingabe einer Rücklage und ruft deren Use-Cases |
| Zeile, Dialog, Verlauf | `ui/budgets/` (`Listenbudget` fasst beide Sorten) |

Was daran Entscheidung ist:

- **Budgets rufen Rücklagen, nie umgekehrt** (Rangfolge 8 über 7). Die Rücklagenseite
  kennt das Wort „Budget" weiter nicht; sie lässt die, die weiterlaufen, nur aus ihrer
  Liste weg (`ruecklagenLaden`).
- **Die Sorte wird beim Anlegen gewählt und steht danach fest.** Ein Wechsel hiesse, den
  Übertrag verfallen zu lassen oder einen zu erfinden.
- **Es heisst wie seine Kategorie**, wenn es hier angelegt wird: ein Budget hat keinen
  Namen, die Rücklage dahinter braucht einen. Ein Bestand aus der Zeit als Rücklage
  behält seinen („Reparaturen Auto") und zeigt ihn in der Liste.
- **Ein Konto darf fehlen**, anders als beim monatlichen — wie bei jeder Rücklage.
- **Der Balken liest sich bei beiden Sorten gleich**: ganze Länge ist, was diesen Monat
  zur Verfügung steht, gefüllt das Ausgegebene. Mit Übertrag trennt ein Strich den
  Übertrag vom Betrag dieses Monats.
- **Die Kennzahl „Auslastung" bleibt bei den monatlichen**: ein Übertrag ist kein Rahmen
  dieses Monats, und mit ihm im Nenner sähe jeder Monat entspannter aus.

**Was NICHT mitgezogen ist** und weiter „Rücklage" sagt oder zählt: die Summen der
Rücklagenseite (Soll, Deckung, Bedarf, „Wo das Geld liegt" — ihr Geld liegt auf denselben
Konten), die Zeile „Rücklagen" der Ergebnisrechnung, die Pille „aus Rücklage …" im
Kontoauszug, der Einrichtungsschritt. Wer eines davon umstellt, stellt Wörter um, keine
Rechnung.

## Die Liste zeigt Kategorien, nicht Budgets (seit 2026-11-29)

Die Zeilen des Bereichs sind ALLE Ausgabenkategorien in Baumordnung, und an jeder steht,
wer sie trägt: ein Budget, eine Rücklage oder niemand (`kategoriezeilen` in
`application/budgets/budgetsichten.ts`, gezeichnet von `ui/budgets/KategorienListe.tsx`).
Vorher waren die Budgets die Zeilen, und was ein Dach nicht trägt, stand als Halbsatz
daran — welche Kategorie wohin gehört und wofür gar nichts gilt, war nicht abzulesen.

Drei Dinge daran sind Entscheidung:

- **Der Träger kommt aus der einen `zustaendigkeit`**, nicht aus einer zweiten Regel:
  `kategorientraeger` (`core/zustaendigkeit.ts`) fragt sie mit einer Buchung, die es nicht
  gibt, damit keine Zuordnung und kein Kauf greift. So sagt die Liste dasselbe wie die
  Rechnung — auch beim Fundfenster einer Rücklage.
- **„Ausgegeben" und „getragen" sind zwei Zahlen.** Ausgegeben ist der Aufwand der
  Kategorie samt allem darunter; getragen ist der Teil, den der Träger DIESER Zeile nimmt.
  Der Unterschied ist die Auskunft: ein Unterbudget, eine Rücklage darunter, eine
  ausdrückliche Zuordnung — und die Vertragsraten, die kein Budget misst und die deshalb
  eigens dastehen (`vertraglich`).
- **Die Linie am Rand ist Zeichnung**, sie folgt aus der Reihenfolge der sichtbaren
  Zeilen und liegt deshalb in der Oberfläche. Was eine Zeile trägt, entscheidet sie nicht.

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

Aus den bisherigen Ausgaben stuft `core/ausgabenvorschlaege.ts` jede Hauptkategorie ein:
Ausgaben in genug Monaten → ein **Budget** (Median), nur selten, dann viel → eine
**Rücklage**, die weiterläuft (Durchschnitt über alle beobachteten Monate). Heraus kommen
zwei Listen mit eigenen Typen (`Budgetvorschlag`, `Ruecklagenvorschlag`). Seit 2026-11-30
zeigt der Bereich Budgets beide, in ZWEI Karten untereinander: die zweite legt ein Budget
mit Übertrag an (`ui/budgets/UebertragVorschlaege`). Vom 16. bis 30.11.2026 stand sie im
Bereich Rücklagen — dort, wo ihr Ergebnis damals landete; die Regel dahinter gilt
unverändert: ein Vorschlag steht in dem Bereich, in dem sein Ergebnis steht.

Bis 2026-11-16 war es EINE Liste mit einem Feld `art`, und sie stand ganz im Bereich
Budgets: ein Vorschlag „Rücklage" öffnete dort den Dialog einer Rücklage, und wer ein
Budget erwartete, fand das Ergebnis in einem anderen Bereich. Drei Dinge daran sind
Entscheidung:

- **Die Einstufung bleibt eine Rechnung** und liegt deshalb direkt in `src/core/` und
  `src/application/` (`application/ausgabenvorschlaege.ts` lädt für beide Bereiche). Zwei
  Funktionen mit je einer Hälfte der Schwelle könnten auseinanderlaufen, und eine
  Kategorie stünde in beiden Karten oder in keiner.
- **Die Zahlen sind dieselben wie vorher**: dieselbe Kategorie bekommt denselben Betrag,
  nur im richtigen Bereich (`ausgabenvorschlaege.test.ts`).
- **Der Merkzettel ist je Karte getrennt** — mit einer Ausnahme: die Karte für
  Unregelmässiges liest den alten Schlüssel `budgetvorschlag.ignoriert` mit, weil darin auch Rücklagen
  stehen können, die vor der Trennung über „kein Budget" verworfen wurden. Geschrieben
  wird dort nur `ruecklagenvorschlag.ignoriert`. Eine Migration braucht es nicht.

## Der Budgetbetrag ist eine Reihe, kein Wert

`budget_betrag` hält je Budget die Beträge mit dem **Monat, ab dem sie gelten**. Ein Budget
ohne Zeile dort ist keins — die letzte Version lässt sich nicht löschen, nur das ganze
Budget.

Der Grund ist derselbe wie beim Beleg: **eine Änderung darf die Vergangenheit nicht
umschreiben.** Vorher stand der Betrag als Spalte an `budget`, und wer im August von 400 auf
450 ging, sah rückwirkend jeden Monat mit 450 geplant — nicht mehr feststellbar, wogegen er
damals gemessen hatte. Bei einem aufbauenden Budget rechnete es zusätzlich den ganzen Sockel
neu, weil dessen Rahmen `Rate × Monate` war.

**MONAT und nicht Datum.** Ein Budget ist eine Monatsgrösse; ein Wechsel mitten im Monat
müsste anteilig gerechnet werden, und dafür gibt es keinen fachlichen Grund. Geändert wird
zum Ersten.

Wer den Betrag eines Monats braucht, fragt `betragImMonat` — **nie `betraege[0]` und nie den
letzten Eintrag.** Vor der ersten Version ist er 0, nicht der erste Betrag: da war nichts
geplant, und einen Rahmen rückwirkend anzunehmen hiesse, eine Planung zu erfinden, die es
nie gab. Aus demselben Grund summiert die Ratenreihe einer Rücklage über die Monate,
statt zu multiplizieren (`ratenBis` in `../ruecklagen/topf.ts`).

**Wann die erste Version anfängt, sagt beim Anlegen der Nutzer.** Der Dialog zeigt seit
2026-09-13 ein Feld „Gilt ab", vorbelegt mit dem laufenden Monat. Vorher stand es nur
beim Aufbauenden (dort als Sammelanker `start`), und ein monatliches Budget
begann zwangsläufig im laufenden Monat — wer eines für etwas anlegte, das seit dem Frühjahr
läuft, sah jeden Monat davor mit Rahmen 0 und in der Auswertung lauter Überziehungen, die
nie welche waren.

Das widerspricht der 0 oben nicht, sondern schärft sie: **eine Angabe ist keine Annahme.**
Rückwirkend von selbst zu füllen — etwa ab der ersten Buchung — bliebe verboten; der Monat
kommt von jemandem, der ihn hinschreibt.

Beim BEARBEITEN steht das Feld nicht da: ab wann ein GEÄNDERTER Betrag gilt, sagt die
Betragsreihe darüber. Dieselbe Form hat seit Paket 4 die Ratenreihe einer Rücklage im
Dialog der Rücklage.

## Ein Dach gilt für alles ausser seinen Unterbudgets

Seit 2026-11-09, und das ist die Bedeutung, die gemeint war: „Mobilität" mit 50 €,
darunter „Tanken" mit 100 € heisst 50 € für alles in Mobilität ausser Tanken, und 100 €
fürs Tanken. Zwei Rahmen, zusammen 150 € im Monat. Das Unterbudget nimmt dem Dach
seine Kategorien weg (`budgetKategorien`, nur für den Verbrauch) und sonst nichts.

Vorher zog es zusätzlich seinen BETRAG vom Dach ab (`effektiverMonatsbetrag`, gelöscht),
als wäre das Dach ein Rahmen, der sich auf seine Teile verteilt. Bekam das Kind mehr als
das Dach, lief dessen Rate ins Minus, und ein aufbauendes Dach (damals gab es das) sank
Monat für Monat ohne eine einzige Ausgabe. Wer eine Aufteilung EINES Rahmens braucht, baut sie als eigene
Funktion — nicht als stille Verrechnung in der Rate.
