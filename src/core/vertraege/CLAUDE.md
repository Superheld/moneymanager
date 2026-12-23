# Verträge — Zuordnung und Erkennung

Gilt für die Zuordnung von Buchungen zu Verträgen und für die Erkennungsregeln. Was überall gilt, steht in der `CLAUDE.md` des Projekts.

## Die Zahlung steht am Vertrag, die Planung liest eine Regel

Ein Vertrag trägt seine Zahlung selbst: `Vertrag.zahlung` mit Betrag, Rhythmus, erster
Fälligkeit, Charakter, Konto und (bei einer Umbuchung) Gegenkonto — Spalten der Tabelle
`vertrag`. Eine eigene Tabelle dafür gibt es nicht (`zahlungsregel`, aufgelöst mit Migration
84): das wären zwei Zeilen für eine Sache, und alles, was beide betrifft (das Ende einer
Kündigung), müsste an zwei Stellen stehen.

**Der Typ `Zahlungsregel` ist geblieben, als Sicht.** Projektion, Monatsausblick,
Liquidität und Ergebnisrechnung lesen weiter Regeln (`ZahlungsregelRepository.alle()`);
`regelAusVertrag` baut sie aus dem Vertrag. Drei Dinge folgen daraus:

- **Eine Regel hat keine eigene Id mehr** — sie trägt die des Vertrags, und ihre
  Bezeichnung ist der Anbieter.
- **Der Port kann nur lesen.** Wer eine Zahlung ändert, speichert den Vertrag.
- **Ein Vertrag ohne Zahlung plant nichts.** Das gibt es nur im Altbestand (ein Vertrag,
  dessen Regel fehlte); die Oberfläche legt keinen an. Die Spalten sind deshalb nullable,
  und `zahlung` gibt es nur ganz oder gar nicht.

In Tests schreibt `planzahlungSpeichern` (`src/testwerkzeug/planzahlung.ts`) eine geplante
Zahlung in dieser Form.

## Was noch aussteht, sagt eine Rechnung

`offeneFaelligkeiten.ts` ist die EINE Stelle dafür, welche Fälligkeit eines Vertrags
offen ist: die kommenden ohne die erledigten, und davor die überfällige, angesetzt auf
heute. Erledigt ist, wozu eine dem Vertrag ZUGEORDNETE Buchung am nächsten liegt
(`gebuchteFaelligkeiten` in `faelligkeit.ts`), oder was die Bank schon vorgemerkt hat
und die Erkennung genau einem Vertrag zurechnet (`vertragFuerVormerkung` — auch über die
Gläubiger-ID, und eine geplante Umbuchung am Weg über die Gegen-IBAN). Wer
vorausrechnet — die Liquiditätsvorschau, die Vorschau der Übersicht
(`vorschauAlleKonten`) —, fragt hier und projiziert nicht selbst. Die Regeln im
Einzelnen stehen in `src/core/konten/CLAUDE.md` unter „Die Liquiditätsvorschau".

**Im Voraus begleicht eine Zahlung eine Fälligkeit nur ein halbes Vierteljahr weit**
(`HOECHSTENS_VORAUS_TAGE`). Ohne die Grenze reichte der Jahrestakt ein halbes Jahr zurück, und
nach einem Wechsel von monatlich auf jährlich galt die letzte Monatsrate als die nächste
Jahresrate. Eng ist sie nicht: in den Wochen vor dem Termin sieht eine Monatsrate am Datum
allein aus wie eine früh bezahlte Jahresrate. Das trennt erst der Tag des Wechsels.

**Zahlungen bis zum Wechsel des Turnus begleichen nur, was bis dahin fällig war**
(`Vertragszahlung.turnusSeit`, Migration 100). Drei Dinge daran:

- **Es setzt sich selbst** (`turnusSeitFuer`), sobald ein anderer Turnus gespeichert wird, in
  beiden Wegen (`vertragAendern`, `vertragAktualisieren`). Keine Maske zeigt oder schickt es, jede
  andere Änderung lässt es stehen. Leer heisst „kein Wechsel bekannt": dann gilt nur die Grenze
  oben.
- **Der Tag des Wechsels zählt noch zum alten Turnus.** Wer umstellt, sobald die letzte alte Rate
  gebucht ist, tut es oft am selben Tag. Was an diesem Tag oder davor fällig war, begleicht eine
  Zahlung weiter: die Jahresrate vom 1., am 5. umgestellt, ist bezahlt.
- **Die eingetragene nächste Zahlung kann den Tag nach hinten schieben**: überspringt sie eine
  Fälligkeit, die noch kommt, gilt die als erledigt.

Was er nicht weiss: eine alte Rate, die erst NACH dem Umstellen gebucht wird, und eine neue, die
beim Umstellen schon früh gebucht, aber noch nicht fällig ist. Beide sehen aus wie ihr Gegenteil.

**Die Vertragsliste liest die Vorschau der Übersicht** (`offeneZahlungen`): beide müssen für
dieselbe Rate denselben Tag nennen. Eine `Vertragszeile` trägt deshalb zwei Termine —
`naechsteZahlung` kommt nur aus Takt und heutigem Tag, `offeneZahlung` weiss, was gebucht,
vorgemerkt oder überfällig ist. `letzteBuchung` ist die jüngste zugeordnete Buchung bis
heute. Die Kennzahl `nochBisMonatsende` summiert die offenen Zahlungen bis zum
Monatsletzten über dieselben Verträge wie die Fixkosten (Aufwand, keine Einnahmen, keine
Umbuchungen), aber an ihrem Tag statt anteilig.

**Eine Buchung mit einem Tag nach heute geht noch ab** (`offeneZahlungen`, entschieden am
2026-12-23), wie in der Monatsplanung: heute steht sie unter „noch", an ihrem Tag unter
„abgegangen", nie in beiden. Ihre Fälligkeit gilt als erledigt, doppelt zählt sie deshalb
nicht. In „frei je Konto" ist sie dagegen KEIN Abzug: sie steckt schon im Kontostand, und ein
zweiter Abzug nähme dasselbe Geld zweimal.

**Was Verträge kosten, Zahlung für Zahlung, sagt `vertragskosten.ts`** — für den laufenden
Monat und für die zwölf eines Jahres dieselbe Rechnung, damit derselbe Monat überall dieselbe
Summe trägt. Zurück zählt das Gebuchte, nach vorn die Vorschau, immer nur Ausgaben.

## Kündigen: ein Ende als Datum, der Status abgeleitet

Ein gekündigter Vertrag wird nicht gelöscht, er bekommt ein `ende` — den letzten Tag, an
dem er gilt („gekündigt zum"). Leer heisst: läuft. Ein Datum und kein Schalter, weil eine
Kündigung fast immer in der Zukunft wirkt: bis dahin wird weiter gezahlt und geplant.

- **Der Status ist abgeleitet** (`vertragsstatus(v, heute)`): ohne Ende `aktiv`, mit
  einem Ende heute oder später `gekuendigt`, danach `beendet`. Die Spalte `vertrag.status`
  ist seit Migration 86 weg — neben dem Datum wären es zwei Felder auf dieselbe Frage.
- **Die Planung hört nach dem Ende auf**, ohne eigenen Code je Bereich: `regelAusVertrag`
  gibt der Regel das Ende mit (`vertragsende`), und `projiziereRegel` plant danach nichts
  mehr. Der letzte Tag zählt noch.
- **Gekündigt kostet weiter, beendet nicht** (`vertragLaeuft`): ein gekündigter Vertrag
  zählt bis zu seinem Ende in die Kosten je Monat, sonst zeigte die Kennzahl Geld als
  frei, das noch monatelang abgeht.
- **Der Vertrag bleibt stehen**, und mit ihm die Zuordnungen seiner Zahlungen. Er verdeckt
  weiter den Vorschlag desselben Anbieters, und die Erkennung ordnet ihm auch nach dem
  Ende zu: eine Schlusserstattung gehört dazu, und eine Abbuchung nach der Kündigung soll
  auffallen, statt als neuer Vorschlag aufzutauchen. Löschen nähme beides mit.
- **Ein gekündigter Vertrag hat keinen Kündigungstermin mehr** — das ist erledigt.
- **Die neue Oberfläche fragt nie, ob man einen Vertrag behält** (entschieden am 2026-12-23, für
  jeden Turnus): er gilt als behalten, bis ihn jemand beendet. Der Termin steht als Angabe im
  Blatt und hinter dem Filter „Kündbar", nicht unter „Zu erledigen". Eine gemerkte Antwort
  („behalten bis zum nächsten Termin", Migration 99) ist deshalb mit Migration 101 wieder weg.
  `kuendigungsterminNaht` lesen nur noch die alte Oberfläche und `/mcp`. Auch die Vertragsart
  (`abo`, `dauervertrag`) wirkt nur dort; die neue legt `abo` an und lässt sie sonst stehen.
- **Ohne Angabe zur Kündigung gibt es keinen Termin und keine Warnung**
  (`angabeZurKuendigung` in `vertrag.ts`): „automatisch" ohne Monate, ohne Frist und ohne
  Mindestlaufzeit heisst „nichts eingetragen", nicht „jederzeit kündbar". Die Maske belegt
  die Monate deshalb nicht vor. „Keine Verlängerung" zählt als Angabe.

**Speichern löscht nicht, was die Eingabe nicht nennt** (`vertragAktualisieren`): fehlt ein
Schlüssel, bleibt der Bestand; ein leerer Text leert. Die Maske schickt geleerte Felder als
`undefined` MIT Schlüssel, und das leert — ausser bei Vertragsnummer und Notizen, die sie
nicht kennt. Eine Maske mit weniger Feldern lässt den Schlüssel also weg.

**Die neue Oberfläche schreibt über `vertragPflege.ts`**: Kennung und Änderung, was nicht
genannt ist, bleibt. Zwei Dinge daran:

- **Geändert wird der NÄCHSTE Tag, nicht der erste** (`ersteZahlungFuer`): die Reihe rückt mit
  und reicht so weit zurück wie vorher. Setzte man den Beginn auf den neuen Tag, verlöre der
  Plan alles davor.
- **Beim Anlegen liest der Ort der Daten die bisherigen Zahlungen selbst nach** (`vertragsspur`):
  seit wann, Gläubiger-ID, Spanne und Fenster für die Erkennung kommen nicht aus dem Formular.
  Liegt der gewählte Tag im Takt dieser Zahlungen, beginnt der Vertrag mit der ersten.

## Ein Vertrag hat zwei Beträge: was abgeht und was er kostet

Die Zahlung des Vertrags (`Vertrag.zahlung`) trägt den Betrag **je Fälligkeit** — die Auszahlung. Daneben steht, was
der Vertrag **den Monat kostet**: derselbe Betrag auf die Monate des Rhythmus verteilt
(`kostenJeMonat` in `vertrag.ts`). Das sind die beiden Sichten aus `src/core/CLAUDE.md`
(„Auszahlung und Kosten"), und der Bereich zeigt beide, weil erst die zweite einen
Jahresbeitrag mit einem Monatsabo vergleichbar macht.

Die Kennzahlen über der Liste (`pflichtenJeMonat`) sind die erste Stufe der
Ergebnisrechnung, über die Verträge als Plan: Fixkosten, geplante Einnahmen, und was
**nach den Pflichten** bleibt. Drei Dinge daran:

- **Sortiert wird nach dem Charakter der Regel**, wie in `core/ergebnis.ts`: Aufwand sind
  Fixkosten, Ertrag Einnahmen. Das Wort „nach den Pflichten" steht auch in der
  Ergebnisrechnung, und zwei Bereiche, die darunter Verschiedenes sortieren, wären zwei
  Wahrheiten. Übersicht und Planrechnung tragen dieselbe Stufe nach Fälligkeit (seit
  2026-11-22 bzw. 2026-12-01) — dort steht ein einzelner Monat, wie er ansteht, hier die
  Dauerrate; das ist eine andere Frage und kein Widerspruch.
- **Ein Umbuchungsvertrag zählt in keine der beiden Summen.** Er bewegt eigenes Geld und
  kostet nichts. Eine Summe „pro Monat" über alle Regeln mischte Einnahmen, Ausgaben und
  Sparraten und beantwortete keine Frage.
- **Nur `beendet` nimmt einen Vertrag heraus** (`vertragLaeuft`). Ein gekündigter läuft
  bis zu seinem Ende und kostet bis dahin; ihn mit der Kündigung herauszunehmen zeigte
  Geld als frei, das noch abgeht.

`kostenJeMonat` RUNDET, `monatsanteil` in `core/ergebnis.ts` nicht — und beides ist
richtig. Dort wird eine einzelne Zahlung auf ihre Monate verteilt und muss auf den Cent
aufgehen (der Rest fällt in den ersten Monat), weil die Überleitung sonst nicht gegen die
Bank stimmt. Hier ist die Dauerrate gefragt, die für jeden Monat gilt.

## Zuordnungen stehen an der Buchung

`kategorie_id` und `vertrag_id` sind **Spalten von `ist_buchung`**, nicht eigene Tabellen.
Beide Beziehungen sind N:1 (viele Buchungen, eine Kategorie bzw. ein Vertrag), und dafür
ist eine Fremdschlüsselspalte die Form. Der Lebenszyklus-Grund des Belegs (`src/application/import/CLAUDE.md`) greift hier nicht:
keine der beiden ist ein Beleg, und beide ändern sich gleich oft.

Zu jeder gehört eine **Herkunft** (`kategorie_herkunft`, `vertrag_herkunft`), und die
leistet mehr, als ihr Name sagt. Sie unterscheidet nicht nur Automatik von Handarbeit,
sondern sagt beim Vertrag auch, ob überhaupt schon entschieden wurde:

| `vertrag_id` | `vertrag_herkunft` | heisst |
|---|---|---|
| leer | leer | noch nie entschieden — die Automatik darf ran |
| leer | gesetzt | **gehört ausdrücklich zu keinem Vertrag** — Hand, bleibt |
| gesetzt | — | zugeordnet |

Die mittlere Zeile ist der Grund, warum es die Spalte gibt: ohne sie käme ein von Hand
korrigierter Fehlgriff der Automatik beim nächsten Abgleich zurück. Wer `vertrag_id`
zurücksetzt, muss `vertrag_herkunft` mit zurücksetzen — sonst bleibt die Buchung für die
Automatik gesperrt.

## Wann gepflegt wird: nach dem Schreiben, nie beim Lesen

Zwei Schritte bringen Erkennungen und Zuordnungen auf den Stand des Bestands:
`erkennungenNachziehen` (jeder Vertrag ohne Regel bekommt die Standardregel, ausser einem
Umbuchungsvertrag) und `zuordnungenAbgleichen` (die automatischen Zuordnungen neu, nur die
Deltas, `manuell` bleibt). Zusammen heissen sie `vertraegePflegen`
(`application/vertraege/vertragszuordnung.ts`).

**Seit 2026-12-07 laufen sie nach jedem Schreibweg, der ändert, was eine Zuordnung
entscheidet** — eine Buchung (Datum, Betrag, Konto, Charakter, Gegenkonto), ihr Beleg, ein
Vertrag samt Zahlung, seine Regel, eine Zuordnung, die an die Regel zurückgeht — und beim
Start der App. Gebunden wird das in `adapters/dienste.ts` (`danachPflegen` voll,
`danachGezieltPflegen` für einzelne Buchungen), der Bankabruf pflegt im Use-Case
(`abrufAusfuehren`, voll). Am Anfang von `vertraegeLaden` gehören sie nicht hin, und das hat
zwei Gründe: ein Lesen schriebe, sobald es etwas zu tun gibt, und läse dafür bei jedem
Öffnen den Bestand zusätzlich durch; und eine neue Buchung stünde in allen anderen Bereichen
erst an ihrem Vertrag, wenn jemand die Verträge geöffnet hat.

Was dazu gehört:

- **Lesen schreibt nicht.** `vertraegeLaden` und jede andere Sicht lesen nur; geprüft in
  `adapters/vertragspflege.test.ts` an jeder Tabelle.
- **Jeder Schreibweg ist eingeteilt**: er pflegt gezielt, voll, im Use-Case, oder er
  braucht es nicht — mit Grund (Kategorie, Notiz, Prüfmarke, Handzuordnung …). Die Art
  steht in `testwerkzeug/schreibwege.ts` (`VERTRAGSPFLEGE`), gezählt wird sie im Test, und je
  Weg, der pflegt, gibt es einen Fall, nach dem ein voller Lauf nichts mehr findet. Ein
  neuer Schreibweg ist rot, bis er eingeteilt ist.
- **Gezielt, wo nur einzelne Buchungen sich ändern** (seit 2026-12-13, `buchungenPflegen`):
  Buchung bearbeiten, teilen, löschen, zurücksetzen, die Wege der Umbuchung, ein Beleg,
  eine Zuordnung, die an die Regel zurückgeht, das Verbuchen aus dem Eingang. Gelesen und
  abgeglichen werden nur diese Buchungen, nicht der Bestand. Das ist kein Näherungsweg,
  sondern derselbe: **die Zuordnung einer Buchung hängt an ihrer eigenen Spur, den Regeln
  und ihrer bisherigen Zuordnung, an keiner anderen Buchung.** Das Fälligkeitsfenster prüft
  ihr Datum gegen ein festes Fenster, die Umbuchungsregel ihren Termin gegen die
  Fälligkeiten der Regel; „eine Zahlung je Periode" gibt es nicht, also verdrängt keine
  Buchung eine andere. Welche Buchungen ein Weg berührt, schreibt `dienste.ts` an Ledger und
  Belegen mit (`danachGezieltPflegen`) — so kommt das Gegenbein beim Paaren mit, ohne dass
  jeder Use-Case seine Liste führt. Wer eine Regel einführt, die über mehrere Buchungen
  urteilt, macht den gezielten Weg falsch und muss ihn hier zurücknehmen.
- **Voll, wo mehr als einzelne Buchungen betroffen sein können**: ein Vertrag, seine
  Zahlung oder seine Regel (sie können jede Buchung treffen), ein Dateiimport, das Löschen
  eines ganzen Kontos, der Start — und ein Stapel über `GEZIELT_HOECHSTENS` Buchungen. Nur
  der volle Lauf zieht Regeln nach: einen Vertrag ohne Regel hinterlässt nur ein Weg an
  Verträgen, und der pflegt voll.
- **Scheitert ein gezielter Weg mittendrin**, wird trotzdem gepflegt, was er bis dahin
  berührt hat. Ein späterer gezielter Lauf holt eine halb geschriebene Buchung nicht mit;
  der volle (spätestens beim Start) schon.
- **Der Start der App heilt.** Ein Bestand aus einer Fassung, die erst beim Öffnen pflegte,
  ein Bestand nach einer Migration und der Spielstand (er schreibt Zuordnungen direkt)
  sind nach `appStarten` gepflegt.
- **Nachgezogen wird nur, wenn ein Vertrag ohne Regel da ist.** Erst dann lädt der Schritt
  die Belege für die Gläubiger-ID; sonst kostet er drei kleine Abfragen.

## Aus denselben drei Zuständen wird die Regel abgeleitet

Seit 2026-09-05 liest die Erkennung die Tabelle oben auch RÜCKWÄRTS: aus den zugeordneten
Zahlungen entstehen Vorschläge für die Merkmalsliste (`core/vertraege/merkmalsableitung.ts`,
sichtbar im Erkennungsabschnitt des Vertragsdialogs). Das ist dieselbe Messung wie die
Vorschau, nur andersherum — Kandidaten bilden und durch `merkmalsTreffer` schicken.

**Beleg ist ausschliesslich `herkunft = 'manuell'`.** Eine Buchung, die die Regel selbst
zugeordnet hat, ist ihr Ergebnis; sie als Beleg zu nehmen ist ein Kreis, und der driftet
langsam: die Regel greift einmal zu weit, der Fehlgriff wird Beleg, das Muster wird
breiter. Die Trennung steht im Schema und geht nur verloren, wenn jemand „alle Buchungen
des Vertrags" schreibt — die naheliegende Formulierung.

Die dritte Zeile der Tabelle ist dabei mehr wert als sie aussieht: ein Nein von Hand ist
die einzige Stelle im Bestand, an der „gehört nicht dazu" WIRKLICH dasteht. Überall sonst
heisst „kein Vertrag" entweder das oder „ist noch niemandem aufgefallen", und man sieht der
Zeile nicht an, welches. Ein Vorschlag, der ein solches Nein trifft, ist für mindestens
einen Fall nachweislich falsch und wird deshalb nicht angeboten.

**Bewertet wird mit DREI Zahlen und keiner Punktzahl** — deckt Belege ab, widerspricht
einem Nein, trifft sonst noch etwas. Eine Verrechnung daraus wäre geraten und sähe als Zahl
aus wie eine Messung; was die drei gegeneinander wiegen, hängt am Fall.

**Eine Umschichtung zählt nirgends mit.** `passtZu` lässt sie aus, ihr Empfängerfeld trägt
je nach Bank die eigene IBAN, den eigenen Namen oder nichts. Zuordnen darf man sie (ein
Umbuchungsvertrag ist genau das), als Beleg wäre sie ein Nenner, den kein Kandidat je
erreicht. Durchgesetzt an einer Stelle: `belegspuren`.

## Was die Regel nicht greift, wird VORGESCHLAGEN — nie zugeordnet

Die Erkennung hängt am Empfänger. Greift sie nicht — der Name im Auszug weicht ab, die
Spanne ist zu eng, die Buchung wurde von Hand erfasst und hat keinen Beleg —, bleibt die
Zahlung ohne Vertrag. Das hat eine sichtbare Folge, seit die Ergebnisrechnung Fixkosten
über die Zuordnung findet: der Vertrag steht in der Übersicht als „offen", seine Zahlung
unter „Ungeplant".

`core/vertraege/zuordnungsvorschlag.ts` sucht deshalb von der anderen Seite: nicht nach
dem Namen, sondern nach dem, was die Zahlungsregel über die Zahlung weiss — Kategorie
(über `kategorieAnteile`), Richtung, Höhe, Termin. Sichtbar am einzelnen Vertrag unter
seinen Zahlungen („Könnte dazugehören"): die Zahl trägt `Vertragszeile.kandidaten`, die
Buchungen selbst kommen seitenweise, wenn der Vertrag aufgeklappt wird
(`zuordnungsvorschlaegeLaden`, seit 2026-12-07). Ebenso die Zahlungen eines Vertrags
(`vertragszahlungenLaden`), die Probe einer Regel im Dialog (`erkennungsprobeLaden`, die
jüngsten Treffer mit der Zahl aller) und der Merkmalsvorschlag (`merkmalsvorschlagLaden`):
gerechnet am Ort der Daten mit denselben reinen Funktionen, die Oberfläche bekommt keine
Zahlungsspuren mehr.

- **Es ist ein Vorschlag, und das ist die Entscheidung.** Selbsttätig gepaart wird mit
  dieser Messung nicht, weil ein Betrag, der zufällig passt, keine Aussage ist. Zur Aussage
  wird er erst durch die Bestätigung — geschrieben wird also nur auf einen Klick, mit
  Herkunft `manuell`. Wer hieraus eine Automatik macht, baut die Betragsnähe wieder ein, nur
  an anderer Stelle.
- **Die Bestätigung ist zugleich ein Beleg.** Eine Handzuordnung ist genau das, woraus
  die Merkmalsableitung (oben) die Regel verbessert. Der Vorschlag repariert damit nicht
  nur die eine Zahlung, sondern führt dahin, dass die nächste von selbst erkannt wird.
- **Über eine entschiedene Buchung wird nicht noch einmal gefragt.** Kandidat ist nur die
  erste Zeile der Tabelle oben. Vor allem das Nein von Hand (zweite Zeile) bleibt
  draussen: sonst stünde dieselbe Frage bei jedem Öffnen wieder da.
- **„Gehört nicht dazu" heisst hier „gehört zu KEINEM Vertrag".** Das Schema kennt kein
  Nein zu einem einzelnen Vertrag, nur das zu allen. Der Knopf sagt deshalb, was er
  schreibt. Für eine Zahlung, die zu einem ANDEREN Vertrag gehört, ist er der falsche —
  die ordnet man dort zu.
- **Die Toleranzen sind auf „lieber zu viel" gestellt.** Was zu viel vorgeschlagen wird,
  sieht man und klickt es weg; was fehlt, sieht niemand. Beim Termin heisst das: bei
  monatlichem Takt schränkt er praktisch nichts ein (die erste Fälligkeit einer Regel ist
  oft geschätzt), erst bei längerem Takt trennt er.
- **Ein Umbuchungsvertrag sucht am WEG statt an der Kategorie** (seit 2026-11-25). Was
  auf seinem Weg liegt und in Höhe und Termin nur ungefähr passt, steht hier; was genau
  passt, ordnet die Erkennung selbst zu (unten).

## Ein Merkmal kann MUSS sein, und die Regel hat ein Fälligkeitsfenster

Die Merkmale einer `Vertragserkennung` sind ohne weitere Angabe ODER-verknüpft: ein Treffer
genügt. Das hat einen guten Grund — derselbe Anbieter steht mal als „Vibora GmbH", mal als
„VIBORA KD" im Auszug, und beide Schreibweisen sollen greifen.

**Zwei Verträge beim selben Einzieher sind damit allein nicht zu trennen.** Zwei Kfz-Policen
derselben Versicherung tragen dieselbe Gläubiger-ID und denselben Namen; unterschieden sind
sie nur an der Policennummer im Verwendungszweck. Die Merkmalsart dafür gibt es, sie hilft
allein aber nicht: als weiteres ODER-Merkmal eingetragen verengt sie die Regel nicht, sie
**erweitert** sie. Beide Verträge träfen beide Zahlungen, und `besser` entschiede das
Gleichstandsduell alphabetisch nach Vertrags-Id. Deterministisch, und deterministisch
falsch.

Zwei Mittel stehen daneben, und sie beantworten verschiedene Fragen:

- **`pflicht` am einzelnen Merkmal.** Alle Pflichtmerkmale müssen treffen, von den übrigen
  genügt eines. Das UND sitzt damit am Merkmal und nicht an der Regel: ein globaler
  Schalter „alles muss treffen" hätte die Schreibweisenliste erschlagen, für die es das
  ODER überhaupt gibt. Ohne Flag verhält sich jede bestehende Regel unverändert — es steht
  im JSON von `vertrag_erkennung.schluessel` und brauchte deshalb **keine Migration**.
- **Das Fälligkeitsfenster** (`monat_von`/`monat_bis`, `tag_von`/`tag_bis`, Migration 72).
  Es ist ausdrücklich etwas anderes als `gueltig_ab`/`gueltig_bis`: die beiden sind feste
  Kalenderdaten und sagen, wie lange es den Vertrag GAB, das Fenster wiederholt sich jedes
  Jahr bzw. jeden Monat. Es trennt dieselben zwei Policen über den Termin — nötig, weil
  manche Institute im Verwendungszweck gar nichts Unterscheidendes liefern.

Drei Dinge darin, die man kennen muss:

- **Zwei Paare und nicht eines.** Eine Jahrespolice wird im Monat fällig, ein Abo am Tag im
  Monat. Ein einziges Feld hätte die zweite Form nicht ausdrücken können, und ein Format,
  das sich selbst auslegt („03-01" ist ein Datum, „01" ein Tag), wäre beim Lesen nicht mehr
  zu entscheiden.
- **Beide Paare wickeln um**, `von` größer als `bis` meint über die Grenze hinweg. Ohne das
  wäre jeder Vertrag mit Fälligkeit um den Jahreswechsel nicht abbildbar.
- **Ein halbes Fenster gilt nicht.** „ab März" ohne Ende ist bei einer Größe, die im Kreis
  läuft, nicht zu deuten — es hiesse entweder „März bis Dezember" oder „März bis Februar",
  und beides wäre eine Vermutung. Fehlt eine Grenze, greift das Fenster gar nicht.

Die Vorrangregel in `besser` hat dafür eine erste Stufe: **mehr erfüllte Pflichtmerkmale
gewinnt.** Beide Regeln passen an dieser Stelle ja bereits, ihre Pflichten sind also alle
erfüllt — wer mehr davon gestellt hat, hat mehr verlangt und mehr bekommen. Eine alte,
breite Regel verliert damit gegen eine neu verengte, ohne dass die Vertrags-Id mitredet.

**Ein übernommener Vorschlag belegt das Fenster vor.** Die Lupe am Vorschlag misst Termine
und Beträge und zeigt sie an; kennte die Regel, die daraus entsteht, nur Name und
Median-Betrag, ginge der Rest des Gemessenen verloren. Übersetzt wird in
`core/vertraege/regelvorlage.ts`, und drei Entscheidungen darin sind keine Rechenschritte:

- **Der Tag gilt für jeden Takt, der Monat nur für den JÄHRLICHEN.** Ein Fenster ist EIN
  zusammenhängender Zeitraum; die vier Termine eines quartalsweisen Vertrags liegen über
  das Jahr verstreut, und das engste Fenster, das sie alle fasst, umspannte zehn Monate.
  Es stünde da und schränkte nichts ein.
- **Gerechnet wird auf dem KREIS, nicht auf der Geraden.** Wer am Monatsletzten abbucht,
  trägt Tage aus beiden Hälften; als Spanne von Kleinstem zu Größtem wäre das „1 bis 31".
  Gefunden wird das Fenster über die größte Lücke. Was samt Puffer mehr als die Hälfte des
  Kreises fasst, entsteht gar nicht erst.
- **Die Betragsspanne wird GEWEITET, nie verengt.** Die abgeleitete Spanne (0,6× bis 1,8×)
  hält fremde Zahlungen an denselben Empfänger draußen, und das bleibt ihre Aufgabe. Was
  die Messung beiträgt, ist der umgekehrte Fall: die Nachzahlung, die über 1,8× liegt und
  sonst aus der eigenen Regel fiele. Eine zu enge Spanne ist der teurere der beiden Fehler —
  was sie wegschneidet, fehlt still, während eine zu weite Spanne eine fremde Zahlung in die
  Trefferliste des Dialogs holt, wo man sie sieht.

**Der Erkennungsabschnitt steht auch beim ANLEGEN.** Dass ein Vertrag ohne Id keinen Ort für
eine Regel hat, stimmt fürs Speichern und nicht fürs Anzeigen — die Vorschau fragt nur,
welche Zahlungen die Merkmale treffen. Ohne den Abschnitt bekäme, wer einen Vertrag von Hand
erfasst, eine Regel zugeschrieben, ohne sie je zu sehen, und käme erst nach Speichern und
erneutem Öffnen an sie heran. Die Vorbelegung (`erkennungsentwurf`) folgt dabei den
Stammdaten, **solange niemand den Abschnitt angefasst hat**: dasselbe Muster wie bei der
Richtung im Buchungsdialog — die Ableitung gilt bis zur ersten eigenen Wahl, danach nie
wieder.

**Die neue Oberfläche schreibt nur die Änderung** (`vertragsregel.ts`): die Merkmale als ganze
Liste, jede Grenze für sich, `null` nimmt eine weg. Ein halbes Fenster weist sie ab, statt es
fallen zu lassen: gespeichert sähe es aus, als gälte es. Beim Anlegen zeigt sie die Regel nicht.

**Der gemeinsame Verwendungszweck steht in der Lupe, wird aber KEIN Merkmal.** Womit alle
Zahlungen einer Gruppe beginnen, ist die Angabe, an der zwei Verträge beim selben
Einzieher auseinandergehen — als automatisches Merkmal wäre es trotzdem falsch: ohne
`pflicht` erweitert es die Regel (genau der Fehler, den das Flag behebt), mit `pflicht`
bricht sie, sobald eine Quelle den Zweck einmal nicht liefert. Angezeigt wird er deshalb
als Auskunft, eingetragen wird er von Hand. Dass eine Zahlung ohne Zweck die Auskunft
ganz entfallen lässt, ist selbst die Aussage: auf dieses Feld ist bei diesem Vertrag kein
Verlass.

**Und die Vorschau zeigt den Verwendungszweck.** Auf ihn werden Regeln gebaut, und ohne ihn
stellte man eine Regel auf ein Feld, das die Maske, in der man das tut, nirgends anzeigt.
Dieselbe Lücke steht noch im Kontoauszug — er **durchsucht** den Zweck (`KontenScreen`),
zeigt ihn aber nicht.

## Die Kategorie des Vertrags rückwirkend auf seine Zahlungen

Seit 2026-09-13 gibt es im Vertragsdialog einen Haken dafür
(`application/vertraege/vertragskategorie.ts`). Der Anlass: die Erkennung ordnet einem
frisch erfassten Vertrag seine Zahlungen von Jahren zurück zu, und die behalten die
Kategorie, die sie damals bekamen — die Zuordnung sagt „gehört zu diesem Vertrag", die
Kategorie daneben widerspricht ihr.

**Es passiert nicht von selbst, und das ist die eigentliche Entscheidung.** Eine
Vertragszuordnung ist eine Aussage über die ZUGEHÖRIGKEIT; daraus automatisch die Kategorie
umzuschreiben machte aus `zuordnungenAbgleichen` — das nach jedem Schreiben läuft, das
eine Zuordnung betrifft (oben, „Wann gepflegt wird") — eine Massenänderung an gebuchten
Daten. Wer eine Zahlung bewusst anders einsortiert hat, verlöre das beim nächsten
Speichern einer Buchung.

Drei Dinge, die daran hängen:

- **Mit Haken überschreibt es AUCH Handarbeit.** Das ist kein Versehen, sondern der Anlass:
  „ich habe das damals falsch einsortiert, der Vertrag weiß es besser". Ein Schutz der
  Handarbeit wäre hier ein Schutz gegen die Handlung, die gerade ausgelöst wurde. Der Haken
  ist bei jedem Öffnen wieder aus.
- **Eine GETEILTE Buchung bleibt stehen.** Bei einer Aufteilung stehen die Kategorien in
  den Teilen; die Kopfkategorie umzuschreiben ließe die Teile stehen und erzeugte einen
  Widerspruch, den die Budgetrechnung je nach Weg verschieden auflöst.
- **Geschrieben wird über `buchungenSammelbearbeiten`**, nicht über eine eigene Schleife:
  dort steht schon, was zu einer Kategorieänderung gehört — Herkunft auf `manuell` (sonst
  holt die Kategorie-Automatik den alten Wert zurück), Charakter folgt der Kategorie,
  Umbuchungs-Bein bleibt unberührt. Damit kommt auch der Journaleintrag mit, den
  `ledger.speichern` schreibt.

## Ein Umbuchungsvertrag wird an Weg, Betrag und Termin erkannt, nicht am Empfänger

Ein gewöhnlicher Vertrag hängt an einem Namen: `vertrag_erkennung` normalisiert die
Gegenpartei und vergleicht mit Unschärfe. Bei einer Verschiebung zwischen zwei eigenen
Konten gibt es diesen Schlüssel nicht — dort steht je nach Bank die eigene IBAN, der
eigene Name oder gar nichts, und aus dem Verwendungszweck etwas zu raten hiesse, sich auf
einen Text zu verlassen, den niemand füllen muss.

Deshalb trägt die **Zahlung des Vertrags** ein `gegenkonto_id`, und `umbuchungErkennung` prüft
strukturell: gleicher Weg (Konto → Gegenkonto), Charakter `Umschichtung`, abgehendes Bein
— und dazu **derselbe Betrag** und ein **Termin** höchstens `UMBUCHUNG_TAGE` neben einer
Fälligkeit.

**Der Weg allein genügt nicht.** Zwischen zwei eigenen Konten wird auch ohne Vertrag
verschoben; jede solche Buchung landete sonst beim Vertrag, nur weil sie denselben Weg
nimmt, und sein Ist hätte mit ihm nichts mehr zu tun.

Was man dazu kennen muss:

- **Der Betrag muss GENAU passen, ohne Spanne.** Ein Dauerauftrag überweist jedes Mal
  dasselbe; eine Spanne finge die Einzelumbuchungen wieder ein. Wer seine Sparrate erhöht
  und den Vertrag nicht nachzieht, sieht die neue Rate als Vorschlag am Vertrag
  (`zuordnungsvorschlag.ts`, innerhalb der dortigen Toleranz) und bestätigt sie — oder
  zieht den Vertrag nach, dann greift die Erkennung wieder von selbst.
- **Der Takt gilt auch rückwärts**, vor die erste Fälligkeit (`naechstgelegeneFaelligkeit`
  mit `rueckwaerts`). Ein Umbuchungsvertrag wird oft erst erfasst, wenn der Dauerauftrag
  längst läuft, und soll die Umbuchungen davor finden. Nach dem Ende des Vertrags greift
  er nicht mehr.
- **Was nicht passt, bleibt ohne Vertrag — und lässt sich von Hand zuordnen.** Der
  Buchungsdialog zeigt die Vertragswahl am abgehenden Bein einer Umbuchung
  (`BuchungDetail`), nicht am ankommenden. „Vertrag daraus machen" steht dort nicht: der
  Dialog dahinter belegt einen Empfänger vor, ein Umbuchungsvertrag hat ein Zielkonto.
- **Nur das abgehende Bein** bekommt die Zuordnung. Beide zuzuordnen hübe die Ist-Summe
  des Vertrags auf: einmal −200, einmal +200, obwohl 200 geflossen sind.
- **`gegenkonto_id` steht an der ZAHLUNG des Vertrags**, wie `konto_id`. Sinnvoll ist es
  nur mit `charakter = 'Umschichtung'`; erzwungen wird das an der Anwendungsgrenze, weil
  SQLite eine Bedingung über zwei Spalten nur mit einem CHECK ausdrücken kann und ein CHECK
  an einer bestehenden Tabelle einen Umbau kostet.
- **Der nächste Abgleich nimmt alte automatische Zuordnungen zurück**, die nur am Weg
  hingen. Das ist gewollt und trifft keine Handentscheidung: `manuell` rührt der Abgleich
  nie an.

Die Vertragsart `umbuchung` hängt daran und trägt eine Folge: **keine
Kündigungswarnung.** Eine Abmachung mit sich selbst kündigt man, indem man sie löscht.
