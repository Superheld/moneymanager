# Buchung — GoBD, Journal und die Schreibwege

Gilt für alles, was eine Buchung protokolliert, zurücksetzt oder löscht. Was überall gilt, steht in der `CLAUDE.md` des Projekts.

## Der Schreibweg der Oberfläche

`buchungPflege.ts` bedient das Buchungsblatt: hinein kommen Kennung und Änderung, gelesen wird
frisch. Es ruft die einzelnen Use-Cases (`buchungErfassen`, `buchungSplitten`,
`umbuchungAusBuchung`, `buchungshistorie`) und hält dazu, was sie nicht wissen:

- **Tag und Betrag stehen fest, wenn die Buchung von der Bank kam**, auch wenn das Konto keinen
  Bankzugang mehr hat, und ebenso auf jedem Konto an der Bank, auch auf dem Weg dorthin oder von
  dort weg (`buchung.vonDerBank`).
- **Eine getrennte Umbuchung ist mit ihrer Kategorie eine Ausgabe oder Einnahme** und zählt so; ohne
  Kategorie bleibt sie eine Umschichtung. Aufgeteilt sagt es die Richtung.
- **Eine aufgeteilte Buchung behält ihren Betrag** und wird keine Umbuchung, bis die Aufteilung weg
  ist (`split.erstAufheben`): sonst stimmte die Summe der Teile nicht, oder sie zählten an einer
  Umbuchung weiter.
- **Zieht die Buchung um, zieht ihr Beleg mit.**
- **Löschen** (`buchungEntfernen`): eine Umbuchung geht ganz, was aus einer Datei kam, zurück in
  den Eingang. Eine von zwei gleichen geht allein (`nurDiese`). Was die Bank geliefert hat, bleibt
  (unten).

## Was die Bank geliefert hat, wird nie gelöscht

Entschieden vom Eigentümer am 2026-12-24: „bankbuchungen sollten nie gelöscht werden können. nur die
händisch angelegten dinge sind rückgängigmachbar“. Der Grund: die Bank ist die Quelle. Ohne ihre
Buchung wiche der Kontostand von ihrem ab, und nachholen lässt sie sich nur, solange das Institut sie
noch vorhält.

- **Jeder Löschweg fragt `bankbuchung.ts`**, bevor er schreibt: einzeln, als Umbuchung, viele
  zugleich. Das Konto steht unter der Buchung und zählt selbst (`core/konten/CLAUDE.md`). Eine Maske
  allein genügt nicht, ein Gerät am Server ruft den Use-Case; sie lässt nur den Knopf weg.
- **Es zählt jeder Beleg der Zahlung** (`hatBankbeleg`), nicht nur der namengebende: eine Zeile aus
  einer Datei, die ein Abruf bestätigt hat, ist eine von der Bank.
- **An einer Umbuchung geht nur die Seite, die nicht von der Bank kam**; die andere steht danach
  einzeln da, wie nach „Trennen“.
- **Eine Zeile aus einer Datei, die auch die Bank gemeldet hat, lässt sich nicht weglegen**
  (`laesstSichWeglegen` in `../inboxsicht.ts`), einzeln nicht und nicht mit einer Suche.
- **Und der nächste Abruf bucht sie** (`nachzubuchen`), auch eine weggelegte: ein Abruf wird eins zu
  eins gebucht. Weggelegt bleibt nur, was neben einer gebuchten liegt, die dieselbe sein kann; dort hat
  jemand schon entschieden. Ist die App sich bei zwei Zeilen nicht sicher, stehen beide da, und
  „Zu erledigen“ fragt.
- **Der Beleg löst sich nicht von seiner Buchung** (`belegstandSpeichern`): sonst wüsste niemand
  mehr, woher sie kam, und sie liesse sich im nächsten Schritt löschen.
- **Was jemand an ihr geändert hat, bleibt änderbar** und lässt sich zurücknehmen: Kategorie,
  Bezeichnung, Aufteilung, Umbuchung.

Früher liessen sich Zeilen von der Bank verwerfen. Was so verworfen ist, bleibt es.

## Wie weit die App den GoBD folgt

Die GoBD gelten für **Buchführungspflichtige**. Diese App führt einen privaten Haushalt und
ist ihnen **nicht unterworfen** — ihre Grundsätze sind hier trotzdem das richtige Maß, weil
sie beschreiben, was eine Aufzeichnung glaubwürdig macht. Der Abschnitt steht hier, damit
niemand später raten muss, was bewusst erfüllt ist und was bewusst nicht.

| Grundsatz | Stand |
|---|---|
| **Nachvollziehbarkeit** | Beleg und Buchung sind verbunden (`umsatz_verarbeitung.istbuchung_id`), Änderungen an Buchungen stehen im `buchung_journal` |
| **Vollständigkeit** | Der Import legt jede Zeile an, auch Verworfenes bleibt sichtbar |
| **Richtigkeit** | Geld ist Integer Cent, Fremdschlüssel halten das Schema zusammen |
| **Ordnung** | Ein Ort je Sachverhalt, keine verwaisten Verweise mehr |
| **Unveränderbarkeit** | **teilweise** — siehe unten |
| **Aufbewahrung** | lokal, nichts verfällt von selbst |
| **Verfahrensdokumentation** | diese Datei und die Doku ausserhalb des Repos |

### Was die Unveränderbarkeit heute leistet

**Der Beleg wird nie GEÄNDERT, und seit 2026-09-06 ohne Ausnahme.** `umsatz_roh` wird nach
dem Anlegen nicht mehr beschrieben, auch nicht, um fehlende Felder zu ergänzen: eine zweite
Fassung steht als eigener Beleg daneben, statt in die vorhandene Zeile geschrieben zu
werden. Was eine Quelle geliefert hat, steht unverändert da.

**Seit 2026-09-13 lässt er sich aber LÖSCHEN**, an genau einer Stelle: beim endgültigen
Löschen eines stillgelegten Kontos (siehe `src/core/konten/CLAUDE.md`), und seit 2026-12-24 nie
ein Beleg von der Bank. Das ist kein Widerspruch zum Absatz darüber
— unveränderlich heisst „nicht umgeschrieben", und eine gelöschte Zeile behauptet nichts
Falsches. Es ist trotzdem die Grenze der Unveränderbarkeit, und sie gehört benannt statt
beiläufig überschritten: der Inhalt der Buchungen bleibt im `buchung_journal`, der WORTLAUT
der eingelesenen Zeile nicht.

**Änderungen an Buchungen sind protokolliert.** Jedes Anlegen, Ändern und Löschen schreibt
einen Eintrag ins `buchung_journal` — mit dem ganzen Zustand vorher und nachher, nicht mit
Unterschieden. Der ursprüngliche Inhalt bleibt damit feststellbar, auch nachdem die Buchung
gelöscht wurde. Deshalb trägt die Tabelle bewusst **keinen** Fremdschlüssel auf
`ist_buchung`: sie muss die Löschung überleben.

### Und seit 2026-08-28 ist es lesbar

Das Journal steht im Aufklapper des Buchungsblatts unter „Was geändert wurde"
(`buchungsverlauf`): die Einträge, der Unterschied zum Stand bei der Entstehung, und ein Weg
zurück. In einer Liste trägt eine Zeile mit Einträgen
keine Marke: fast jede Zeile hat welche, und eine Marke an fast jeder Zeile sagt nichts.

**Es gibt ZWEI Wege zurück, und sie bedeuten Verschiedenes.** Gebaut ist bislang der erste:

| | Quelle | reicht zurück bis | liefert |
|---|---|---|---|
| Stand bei Entstehung | Journal | 23.08.2026 | die Buchung, wie sie **damals** war |
| Stand des Belegs | `umsatz_roh` | den ganzen Bestand | die Buchung, wie sie **heute** entstünde |

Der zweite liefert den heutigen Kategorievorschlag, nicht den von damals — meist besser,
aber eben eine andere Aussage. Beide unter einen Knopf zu legen und je nach Verfügbarkeit
den einen oder anderen zu nehmen, ergäbe einen Knopf, der zwei Dinge tut, ohne dass man
sieht welches. Wer den zweiten baut, baut ihn daneben.

**Das Journal bleibt dabei eine Aufzeichnung und wird kein Speicher.** Der Unterschied ist
nicht akademisch, er entscheidet über das Risiko: als **Angebot** darf sich ein Rückweg
darauf stützen — fehlt der Eintrag, entfällt das Angebot, und verloren ist nichts, was
nicht ohnehin verloren wäre. Als **Pflichtweg** dürfte er es nicht: dann wäre eine Lücke im
Protokoll Datenverlust statt einer Lücke in der Nachvollziehbarkeit, es liesse sich nie
mehr aufräumen, und „nicht fälschungssicher" (siehe unten) wäre keine hingenommene Grenze
mehr, sondern ein Loch. Ein Ablauf, der einen Eintrag VORAUSSETZT, gehört nicht ans
Journal.

**Ein Umbuchungs-Bein lässt sich nicht zurücksetzen.** Ein Bein allein liefe auf einen von
zwei Zuständen hinaus, die es nicht geben darf: entweder fällt die `transferId` weg und das
Gegenbein zeigt auf ein Paar, das es nicht mehr gibt, oder sie kommt zurück und zeigt auf
ein Bein, das inzwischen einen anderen Betrag trägt. Dafür gibt es „Paarung lösen" — einen
Weg, der beide Seiten anfasst.

**Zwei Felder kommen nicht mit:** `vertrag_id` und `vertrag_herkunft` stehen zwar im
protokollierten Stand, gehören aber der Vertragszuordnung und nicht dem Ledger. Eine
Vertragszuordnung überlebt das Zurücksetzen.

Was damit möglich, aber noch nicht gebaut ist: eine **gelöschte** Buchung wieder anlegen.
Der Stand dafür steht im Journal (`letzterStand`), und es wäre der halbe Weg zum Storno
weiter unten.

### Was offen ist, und warum

- **Storno statt Löschen.** Eine gelöschte Buchung (von Hand oder aus einer Datei) verschwindet weiterhin aus dem Ledger;
  nur ihr letzter Stand bleibt im Journal. Streng genommen verlangen die GoBD, dass sie
  sichtbar bleibt und durch eine Gegenbuchung aufgehoben wird. Das ist eine
  Bedienentscheidung, keine technische — und sie ändert, wie sich die App anfühlt.
- **Wer etwas geändert hat**, wird nicht festgehalten. Bei einem Einzelnutzer ohne Anmeldung
  gibt es nichts zu unterscheiden; sobald es mehrere Nutzer gibt, fehlt es.
- **Das Journal ist nicht fälschungssicher.** Wer die Datei öffnet, kann es ändern. Dagegen
  hülfe nur eine Signaturkette, und die wäre für eine lokale Haushalts-App ein Aufwand ohne
  Gegenwert — der Angreifer wäre der Nutzer selbst.
- **Kein Änderungsprotokoll für Stammdaten** (Konten, Kategorien, Verträge, Budgets). Sie
  beschreiben keine Zahlung; ihre Historie wäre Aufwand ohne Zweck.
- **`kontostand_anker` und `depotwert` werden nicht protokolliert.** Sie sind Beobachtungen
  zu einem Stichtag und werden nur ergänzt, nicht geändert.
