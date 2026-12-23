# Rücklagen

Gilt für Rücklagen in Kern, Anwendung und Oberfläche. Was überall gilt, steht in der `CLAUDE.md` des Projekts.

**Rücklagen kennen keine Budgets** (seit 2026-11-16, `src/architektur.test.ts`,
„Modulgrenzen"): nichts unter `ruecklagen/` bezieht etwas aus `budgets/` — kein Import,
kein Name über die Fassade, kein Use-Case über `dienste`, kein Schlüssel `budgets.…` in
der Oberfläche, auch nicht in einem Baustein, den der Bereich benutzt. Eine Rücklage
braucht für ihren Stand kein Budget. Wo das Budget doch mitspricht — am selben Knoten
gewinnt es, darunter nimmt es ihr Buchungen ab —, ist das eine Abwägung zwischen beiden
und steht bereichsübergreifend in `core/zustaendigkeit.ts`; dort holt die Rücklage ihre Entnahmen
(`ruecklagenEntnahmenAus`). Gleich lautende Texte bekommen eigene Schlüssel unter
`ruecklagen.…`.

## Eine Rücklage: Form und Kategorie (ADR-0006)

Eine Rücklage legt Monat für Monat etwas für eine Sache zurück, die noch kommt, und wird
**abgeschlossen**, wenn sie da ist (Urlaub, ein Gerät). Sie beantwortet zwei Fragen:

| Frage | Feld | Werte |
|---|---|---|
| Woraus ergibt sich die Rate? | **Form** | mit Ziel (`ziel` + `frist_monate`, Rate = Ziel ÷ Frist, gedeckelt aufs Ziel; geändert ab einem Monat, unten) oder frei (Reihe `ruecklage_rate`) |
| Was trägt sie? | **Kategorie** (`kategorie_id`, freiwillig) | mit Kategorie: deren Ausgaben samt Unterkategorien, ab ihrem Fundfenster (`findet_ab`) — und was ihr zugeordnet ist. Ohne: nur, was ihr an der Buchung zugeordnet ist |

**Eine Sorte gibt es nicht mehr** (seit Migration 90). Von Migration 79 bis dahin
unterschied `art` die Rücklage, die weiterläuft (`fortlaufend` — Reparaturen, das
frühere aufbauende Budget), von der, die abgeschlossen wird. Die erste ist wieder ein
Budget, mit eigener Tabellenzeile und eigener Rechnung (`../budgets/CLAUDE.md`, „Zwei
Arten"); jede Rücklage wird abgeschlossen. Die Spalte `ruecklage.art` bleibt im Schema
und trägt nur noch `abschliessend`; eine stehengebliebene `fortlaufend`e liest
`RuecklagenRepository` nicht und meldet sie laut.

Was nach dem Abschliessen folgt (neu beginnen oder beenden), wählt der Nutzer beim
Abschliessen (unten); nur das Ausbuchen des Altbestands folgt weiter der Form.

**Die Kategorie ist freiwillig** (seit 2026-12-01). Zwei Beispiele, zwei Wege:

- **Der Urlaub** bekommt eine eigene Kategorie mit Unterkategorien; die Rücklage hängt
  daran und trägt alles, was dort einsortiert wird, von selbst.
- **Die Kamera** hat keine sinnvolle eigene Kategorie. Die Rücklage hat keine und trägt
  genau die Buchungen, die man ihr im Buchungsdialog zuordnet — eine oder mehrere, aus
  welcher Kategorie auch immer.

Beides ist dieselbe Rücklage; verschieden ist nur, ob neben der Zuordnung auch die
Kategorie findet. Ein Sparziel für etwas Grösseres über längere Zeit ist damit eine
Rücklage, das laufende Unregelmässige ein Budget mit Übertrag.

**„Ohne Kategorie" heisst deshalb nicht mehr „Altbestand".** Den trennt das Fundfenster
(`istAltbestand` in `zuordnung.ts`): eine Sparrate ohne Kategorie UND ohne `findet_ab`
stammt aus der Zeit, bevor Rücklagen ihre Ausgaben fanden. Sie rechnet wie damals, nimmt
keine Zuordnung an und wird mit einer Buchung ausgebucht; trägt jemand eine Kategorie
nach, findet sie ab dem Tag des Speicherns und ist keiner mehr. Ein neu angelegtes
Sparziel ohne Kategorie bekommt sein Fundfenster ab Beginn (`ruecklageAnlegen`) und ist
nie einer. Das Speichern ohne Kategorie erfindet dem Altbestand kein Fundfenster — er
bliebe sonst ohne sein Ausbuchen, und niemand hätte das entschieden. Der Dialog sagt
bei ihm, dass er noch ausgebucht wird.

**Nicht still, aber auf ausdrücklichen Wunsch** (seit 2026-12-05): im Dialog einer
solchen Rücklage steht der Schalter „Als Sparziel führen" (`alsSparzielFuehren` an
`RuecklagenEingabe`, nie vorbelegt). Das Speichern setzt dann `findet_ab` auf den Tag des
Speicherns, und die Rücklage ist ein Sparziel ohne Kategorie: Zuordnungen, Abschliessen
statt Ausbuchen. Was dabei gilt: der Stand ist davor und danach derselbe (ohne Kategorie
findet sie nichts, und eine Zuordnung gibt es erst nachher; `alsSparzielFuehren.test.ts`);
frühere Ausbuchungen bleiben Ausbuchungen — die Geschichte zählt nur das als Abschluss,
was am oder nach dem Fundfenster liegt (`ruecklagenGeschichte`); der Schritt ist nicht
umkehrbar, `findet_ab` wird nirgends wieder geleert, und der Hinweis im Dialog sagt es.
Der Wunsch an einer Rücklage, die kein Altbestand ist, wird abgewiesen
(`ruecklage.keinAltbestand`). Grenze: eine Ausbuchung am selben Tag wie die Umstellung,
ohne Buchung und ohne Betrag, ist von einem Abschluss nicht zu unterscheiden.

**Eine gesetzte Kategorie lässt sich lösen** (Knopf im Dialog). Das ändert, was die
Rücklage in vergangenen Monaten trug — wie ein Wechsel der Kategorie auch; der Hinweis
daneben sagt es.

**Die freie Rate ist eine Reihe mit „gilt ab"**, wie der Budgetbetrag
(`../budgets/CLAUDE.md`): eine geänderte Rate gilt ab dem gewählten Monat, die Monate
davor behalten ihre; die letzte Version lässt sich nicht entfernen
(`ruecklageRateLoeschen`).

### Ein geändertes Ziel gilt ab einem Monat (seit 2026-12-23, Migration 102)

Bis dahin galt es seit dem Beginn: ein höheres Ziel liess den Stand springen und vergangene
Monate anders kosten. Jetzt bleibt, was zurückgelegt ist, und nur der Rest verteilt sich.

| 1.200 in 12 Monaten ab Januar, im Juli wird das Ziel 1.800 | bis Juni | ab Juli |
|---|---|---|
| je Monat | 100 | (1.800 − 600) ÷ 6 = 200 |
| Stand im Juli | 600 | |

**Die eine Stelle ist `zielplan.ts`** (`zielratenBis`, `zielrateIm`); Soll, Stand, Kosten,
Verlauf und Ansprüche fragen sie. `ziel` und `fristMonate` sagen nur, womit der laufende Zyklus
BEGONNEN hat, die Änderungen stehen als Reihe daneben (`zielaenderungen`, Tabelle
`ruecklage_zielaenderung`), wie die Artwechsel eines Budgets. Wer wissen will, was gilt, fragt
`zielIm` (in einem Monat) oder `zielGesamt` und `zielmonat` (zuletzt), nie das Feld.

- **Eine Änderung trägt das GANZE Ziel und den Endmonat**, der Stammsatz das Ziel ohne den
  Anfangsbestand und eine Zahl von Monaten. Die Reihe hält fest, was eingetragen wurde.
- **Gerundet wird je Abschnitt aus dem, was wirklich da ist**: am Ende steht auf den Cent das Ziel.
- **Ist schon so viel da, ist sie fertig**: nichts kommt dazu, nichts geht zurück, und der Endmonat
  ist gleich. Sonst muss nach dem Monat, ab dem es gilt, einer übrig sein (`ruecklage.bisVorGiltAb`);
  der nächste heisst, dass dieser eine den ganzen Rest trägt.
- **Ausgegebenes zählt nicht mit**: was fehlt, misst sich am Zurückgelegten, wie ohne Änderung.
- **Spätere Änderungen fallen weg** (`mitZielAb`), wie beim Artwechsel. Ab dem Beginn gibt es kein
  Davor, dann ändert sich der Stammsatz selbst.
- **Beim Abschliessen bleibt die Reihe stehen**: der Monat sagt, zu welchem Zyklus eine Änderung
  gehört (`zyklen`). Was ab dem Abschlussmonat gegolten hätte, fällt weg. Der neue Zyklus dauert so
  lange, wie der alte zuletzt dauern sollte.
- **Wertverlust und Altbestand haben keine Reihe.** Beim ersten folgt das Ziel aus dem Wert, beim
  zweiten gilt ein geändertes weiter seit dem Beginn.
- **Gibt es eine Änderung, lassen sich Beginn, Form und Art nicht mehr ändern**
  (`ruecklage.zielGeaendert`, `zielFortfuehren` in `ruecklagenPflege`): jedes davon schriebe die
  Monate um, die die Reihe festhält. Die alte Maske ändert das Ziel ab dem laufenden Monat (`zielAb`)
  und schickt es sonst zurück, wie es dasteht. Ohne den Monat (ein Gerät der Leitung 12) gilt es
  seit dem Beginn, solange es keine Änderung gibt.
- **Zwischen Ziel und festem Betrag lässt sich nicht ab einem Monat wechseln.** `hatZiel` und jede
  Rechnung dahinter fragen die ganze Rücklage, nicht einen Monat; das wäre ein eigener Umbau.

Ziel oder Rate, nie beides: durchgesetzt an der Anwendungsgrenze
(`ruecklagenPflege`), nicht im Schema — die Spalten sind nullable, weil SQLite ein „genau
eines von beiden" nicht ausdrücken kann, ohne dass die Migration zur Fingerübung wird.

Am anderen Ende der Rechnung muss kein GEGENSTAND stehen — man legt auch für einen Urlaub zurück.

**Das Ausbuchen ist eine AUFZEICHNUNG und kein Zustand.** Der Zustand steht an der Rücklage
selbst (`beginn`, bei der freien Form `beendet_am`);
`ruecklage_ausbuchung` hält fest, WOFÜR sie draufging — und seit Migration 76, wie der
Zyklus aussah, den sie beendet hat (`zyklus_beginn`, `zyklus_ziel`, `zyklus_frist`,
`zyklus_rate`; im Kern `Ruecklagenzyklus`). Daraus rechnet die Ergebnisrechnung zwei Dinge:
die Rate der Monate VOR dem Ausbuchen und ob der Kauf vom Angesparten gedeckt war
(`zyklusSoll`). Eine Ausbuchung von davor trägt NULL in den vier Spalten; das heisst
„Geschichte unbekannt" und rechnet wie früher — keine Rate davor, der Kauf gilt als gedeckt.

**Eine freie Rücklage wird beendet, nicht gelöscht.** Gelöscht nähme sie ihre Ausbuchung im
selben Moment mit, weil `ruecklage_ausbuchung.ruecklage_id` auf `CASCADE` steht — die
Aufzeichnung, um die es dem Absatz darüber geht. `RuecklagenRepository.alle()` liefert
Beendete nicht aus: der Filter steht im Repository, damit kein Aufrufer ihn vergessen kann.
Wer von Hand LÖSCHT, nimmt die Geschichte weiterhin mit; das ist dann gewollt. Der
Fremdschlüssel auf `ist_buchung` steht deshalb auf `SET NULL` und nicht auf `CASCADE` —
dieselbe Überlegung wie beim `buchung_journal`, nur eine Nummer kleiner.

**Beendete Rücklagen stehen in der Geschichte, nirgends sonst** (seit 2026-11-15). Gelesen
werden sie über einen EIGENEN Weg, `RuecklagenRepository.beendete()`, und nicht über einen
Schalter an `alle()`: jede laufende Rechnung (Deckung, Rate, Fluss, Ergebnis) soll sie nicht
sehen können, ohne es ausdrücklich zu wollen.

Die Geschichte (`ruecklagenGeschichte` in `application/ruecklagen/ruecklagensichten.ts`,
in der Oberfläche `AusbuchungenKarte`) ist EINE Liste von Ausbuchungen — laufende und
beendete Rücklagen zusammen. Eine Ausbuchung ist dasselbe Ereignis, ob die Rücklage danach
neu beginnt oder endet, und die Fragen an sie sind dieselben: wann, wofür, wie viel war
angespart, was war ungedeckt. Die beendete Rücklage ist darin der Sonderfall: ihre
JÜNGSTE Ausbuchung trägt die Pille „beendet". Eine beendete Rücklage ohne Ausbuchung
(über die App nicht herzustellen) erscheint trotzdem, mit dem Tag aus `beendet_am`.

Drei Dinge daran sind Entscheidung:

- **Die Ausgabe ist die verknüpfte Buchung, wenn es sie gibt**, sonst der eingetragene
  Betrag. Dieselbe Wahl trifft die Ergebnisrechnung, wenn sie das Ungedeckte prüft; zwei
  Beträge für denselben Kauf liefen sonst auseinander.
- **Ungedeckt** ist die Ausgabe über dem Zyklus-Soll am Tag des Ausbuchens
  (`zyklusUngedeckt`). Ohne festgehaltenen Zyklus steht „unbekannt" da, nicht 0 — und der
  Kauf gilt, wie in der Ergebnisrechnung, als gedeckt. Gerechnet wird an EINER Stelle
  (`altabschlussUngedeckt` in `topf.ts`), die auch die Ergebnisrechnung fragt.
- **Die Zeile öffnet die Buchung nur, wenn eine dranhängt** (`DataTable` mit
  `istKlickbar`). Wiederaufnehmen oder Löschen einer beendeten Rücklage gibt es dort nicht.

**Das Abschliessen schreibt dieselbe Aufzeichnung** (seit Paket 5): eine Zeile in
`ruecklage_ausbuchung` mit dem festgehaltenen Zyklus, aber ohne Buchung und mit Betrag 0.
Eine eigene Tabelle hätte eine Migration gekostet und zwei Stellen für dasselbe Ereignis
geschaffen; `zyklen()` sieht den Zyklus so ohne Zutun als abgeschlossen. Die Geschichte
erkennt ein Abschliessen an genau dem, was ihm fehlt (keine Buchung, kein Betrag, aber ein
Zyklus — an einer Rücklage, die kein Altbestand ist) und zeigt dafür statt des
Eingetragenen, was die Rücklage im Zyklus trug, und was frei geworden ist (`abschlussstaende` in
`topf.ts`, Spalte „Frei geworden"). Ein Minus steht unter „Ungedeckt".

**Gebucht wird beim Ausbuchen nichts.** Der Kauf ist eine ganz normale Ausgabe vom Konto,
und weil die Deckung gegen den REALEN Kontostand rechnet, fällt sie durch die Abbuchung von
selbst. Eine zweite, kalkulatorische Buchung zeigte dieselbe Bewegung doppelt.

## Abschliessen — und Ausbuchen nur noch im Altbestand

**Eine Rücklage wird ABGESCHLOSSEN, wenn sie kein Altbestand ist** — mit oder ohne Kategorie
(`application/ruecklagen/ruecklageAbschliessen.ts`, Dialog `ui/ruecklagen/AbschlussDialog`,
seit Paket 5). „Mit dem Kauf" und „am Ende des Urlaubs" sind derselbe Handgriff, und es
gibt keine Buchungswahl: die Ausgaben hat sie über die Kategorie oder die Zuordnung schon
gefunden. Der Dialog zeigt den Stand am gewählten Tag (`abschlussvorschau`) und lässt
wählen: **neu beginnen** (ab dem Abschlusstag bei null, mit Ziel auf Wunsch mit neuem Ziel)
oder **beenden**. Vorbelegt ist mit Ziel „neu beginnen", frei „beenden". Vorgeschlagen wird
das Abschliessen nie von selbst.

Was beim Abschliessen gilt, ist entschieden und keine Mechanik:

- **Was übrig ist, wird frei — nur auf dem Konto.** Der Anspruch fällt auf den neuen Zyklus
  bzw. weg; die Ergebnisrechnung bekommt KEINEN Posten dafür, die Raten bleiben Kosten
  ihrer Monate (ADR-0006, „Konservativ gelöst"). Ein Minus hat seinen Monat schon gekostet.
- **Die Rate des Abschlussmonats gehört dem neuen Zyklus** (die bestehende Regel in
  `zyklen`). Beginnt sie neu, kostet der Monat dieselbe Rate wie ohne Abschluss; wird sie
  beendet, entfällt sie — wie jede danach. Im Minus und neu begonnen kostet der Monat das
  Ungedeckte des alten Zyklus und die erste Rate des neuen. Kein Monat VOR dem
  Abschlussmonat ändert sich; `abschluss.test.ts` prüft jede Zeile und die Überleitung.
- **Der Tag liegt im laufenden Monat, nicht nach heute und nicht vor dem Beginn des
  laufenden Zyklus** (`ruecklage.abschlussVormonat`, `…Zukunft`, `…VorBeginn`). Ein
  früherer Tag schöbe die Rate jenes Monats und die Ausgaben danach in den neuen Zyklus —
  ein abgeschlossener Monat kostete dann anders. Der Preis: wer den Monatswechsel
  verpasst, schliesst mit einem Tag im neuen Monat ab.

**Ausgebucht wird nur noch der Altbestand** (ohne Kategorie und ohne Fundfenster, oben):
wie vorher mit Buchungswahl (`buchungswahlFuer`), `budgetrelevant = false` an
der verknüpften Buchung und der alten Kostenregel. Jede andere weist
`ruecklageAusbuchen` ab (`ruecklage.abschliessenStattAusbuchen`): eine verknüpfte Buchung
ihrer Kategorie zählte sonst nach der alten Regel UND über die Kategorie.

## Was die Kategorie einer Rücklage tut

**Sie findet ihre Ausgaben**, ab dem Tag in `findet_ab`: die Rücklage trägt jede Ausgabe
ihrer Kategorie samt Unterkategorien; davor gilt, was ohne sie gälte, und deshalb kostet
kein Monat vor der Umstellung anders. Ein LEERES `findet_ab` heisst: sie findet nichts
über die Kategorie (eine Rücklage von Hand vor Migration 80, eine beendete).

Eine neu angelegte Rücklage findet ab ihrem Beginn; eine nachgetragene Kategorie ab dem
Tag des Speicherns (`ruecklageAktualisieren`), sonst änderte das Nachtragen vergangene
Monate. Der Anspruch auf dem Konto sinkt um das Gefundene (`anspruchAm` in
`ruecklage.ts`): er ist der Stand über null, und eine Rücklage im Minus beansprucht nichts.

Drei Fälle, die man kennen muss:

- **Mehrere Rücklagen an derselben Kategorie: die Buchung wartet** — aber nur an Tagen, an
  denen mehr als eine findet. Sie zählt dann als ungeplant und trägt die Pille „wartet auf
  Zuordnung", bis jemand im Buchungsdialog oder auf der Karte „Wartet auf Zuordnung" im
  Bereich wählt, welche Rücklage sie trägt — oder „keine Rücklage" (`ruecklageZuordnen`,
  Tabelle `ruecklage_zuordnung`, je Anteil über seine Kategorie benannt). Vorbelegt wird
  nichts. Was auf der Karte steht, kommt aus derselben Einordnung wie die Pille
  (`application/ruecklagen/wartendeZuordnungen.ts`); ist nichts offen, steht sie nicht
  da. Der Dialog der Rücklage sagt vorher, wenn an der gewählten Kategorie schon eine
  hängt.
- **Eine Ausgabe darf auch einer Rücklage AUSSERHALB ihrer Kategorie gehören** (seit
  2026-11-22, Nachtrag zu ADR-0006). Der Fall: Fernseher und Rechner stehen beide unter
  „Elektronik", der Fernseher soll aber die Rücklage „Fernseher" belasten. Zur Wahl steht
  dafür jede laufende Rücklage, die Zuordnungen annimmt (`nimmtZuordnungenAn`: mit
  Kategorie, oder ein Sparziel ohne — für das ist dies der einzige Weg) und deren
  laufender Zyklus am Tag der Buchung schon begonnen hat (`fremdeRuecklagen` in
  `zuordnung.ts`); geprüft in `ruecklageZuordnen`, dazu nur bei einer Ausgabe ohne
  Gegenbein (`ruecklage.nurAusgaben`). Gespeichert wird dieselbe Zeile in
  `ruecklage_zuordnung` wie beim Warten, und weil die Zuordnung in `zustaendigkeit` vor
  allem anderen kommt, trägt danach die Rücklage den Anteil — was an seiner Kategorie
  hängt, sieht ihn nicht mehr. Zwei Grenzen, beide konservativ: **nicht vor ihrem
  Beginn** (eine solche Entnahme zählt in keinem Zyklus und kostete nirgends); eine
  Buchung mit **Vertrag** bekommt keine Wahl (sie bleibt Fixkosten, die Zuordnung änderte
  nichts). Dass Budgetverbrauch, Ergebnis und Anspruch dieselbe Buchung gleich behandeln
  — auch bei `budgetrelevant = false` —, prüft `fundfenster.test.ts` („Wirkung 4").
  Im Dialog steht die Wahl dafür hinter „Aus einer Rücklage bezahlt?", wenn an der
  Kategorie nichts zu entscheiden ist (`noetig` an der Wahl).
- **Ein Budget am selben Knoten gewinnt immer** — ein monatliches wie eines mit Übertrag.
  Eine NEUE Rücklage an dessen Kategorie weist die Anwendung ab
  (`ruecklage.kategorieHatBudget`, Hinweis auf eine Unterkategorie), ebenso ein neues
  Budget an der Kategorie einer Rücklage (`budget.kategorieHatRuecklage` in
  `budgetAnlegen`); ein Altfall bleibt stehen, und die Rücklage findet dort nur
  ausdrücklich Zugeordnetes.
- **Der Altbestand rechnet wie vorher** (oben, bis der Nutzer ihn umstellt); ein Sparziel ohne Kategorie trägt, was
  ihm zugeordnet ist.

Eine Rücklage auf einer Unterkategorie nimmt dem Budget darüber ihre Buchungen
ab, wie ein Unterbudget; das Budget sagt es an seiner Zeile („ohne Rücklage …",
`herausgerechnet` in `zustaendigkeit.ts`, nur für Rücklagen, deren Fenster den Tag enthält).

## Der Wertverlust neben dem Stand

Seit Migration 82 kann eine Rücklage sagen, was sie einmal
ersetzen soll: was die Sache wert war, an welchem Tag, und wie lange sie ab da hält
(`Ruecklage.kauf`, Spalten `kauf_datum`, `kauf_preis`, `nutzungsdauer_monate`; alle drei
oder keins, geprüft in `ruecklagenPflege`). Die Spalten heissen nach dem Kauf, gemeint
ist seit 2026-11-27 allgemeiner **ein Wert zu einem Stichtag**: am Kauftag ist der Wert
der Kaufpreis, und wer den Kauftag nicht mehr weiss, trägt den heutigen Wert mit dem
heutigen Tag ein — dieselbe Form wie beim Kontostand und bei den Vermögenswerten. Der Fall: ein Fernseher, vor zwei Jahren gekauft, hält fünf Jahre —
die Rücklage dafür beginnt erst später bei null, und ihr Stand allein sagt nicht, dass der
Fernseher schon zwei Fünftel seines Werts verloren hat.

- **Die Rechnung liest `kauf` nicht** — Stand, Raten, Kosten, Ergebnis und Kontobelegung
  rechnen aus Ziel, Frist und Anfangsbestand. Bei einem Wertverlust setzt die Anwendung
  diese drei beim Speichern AUS `kauf` (unten, „Vom Wert zurück"); an einer Sparrate
  ruht die Angabe.
- **Linear auf null, in vollen Monaten** (`wertverlustAm` in `wertverlust.ts`): Kaufpreis ×
  volle Monate seit dem Kauf ÷ Nutzungsdauer, gedeckelt auf den Kaufpreis. Kein Restwert,
  keine andere Kurve — das wären Annahmen, die niemand getroffen hat.
- **Die Liste zeigt ihn unter der Zeile** („Wertverlust bis heute … · fehlt … · ein Verkauf
  müsste … bringen", das Fehlende nur, wenn der Stand darunter liegt); die grosse Zahl
  bleibt der Stand. Schmal eine kleine Zeile unter dem Balken.
- **Was ein Verkauf bringen müsste** (seit 2026-11-27, `verkaufNoetig` an `Wertverlust`):
  Kaufpreis − Stand, nie unter null; ein Stand im Minus zählt als null. Die Frage dahinter:
  zu welchem Preis müsste die Sache weg, damit Erlös und Zurückgelegtes zusammen wieder
  den Kaufpreis ergeben.
- **Gezeigt wird er nur an einem Wertverlust** (unten, „Die Art"): an einer Sparrate
  ruhen die Kaufangaben, falls welche da sind.
- **Der Verlauf zeichnet ihn als zweite, gestrichelte Linie** (`ruecklagenWertverlust`,
  `zweiteLinie` an `VerlaufChart`), ab dem Kauf — liegt der vor dem Beginn der Rücklage,
  stehen davor leere Monate nur mit dieser Linie.
- **Beim Abschliessen bleibt die Angabe stehen**; wer den neuen Gegenstand einträgt, ändert
  sie im Dialog. Von selbst wird nichts umgeschrieben.

## Die Art: Wertverlust oder Sparrate (Migration 87)

Eine dritte Frage neben Form und Kategorie, und die erste im Dialog: **wofür** wird
zurückgelegt? `Ruecklage.gruppe` (Spalte `gruppe`), vom Nutzer gewählt und gespeichert:

| | sagt | Beispiel |
|---|---|---|
| `wertverlust` | gleicht aus, was EINE Sache an Wert verliert; gemessen am Kaufpreis | Fernseher, Waschmaschine |
| `sparrate` | baut auf, es wird daraus entnommen, darf ins Minus | Urlaub, Reparaturen |

Beide heissen Rücklage; der Bereich zeigt sie in zwei Gruppen.

- **Gewählt, nicht abgeleitet.** Aus eingetragenen Kaufangaben abgeleitet wäre die Gruppe
  eine Entscheidung, die niemand getroffen hat. Migration 87 macht jede bestehende Rücklage
  zur Sparrate, ausser der, an der Kauf und Nutzungsdauer schon standen: die hatte jemand
  eingetragen, damit ihr Wertverlust gezeigt wird.
- **Ein Wertverlust braucht Kauf und Nutzungsdauer** (`gruppePruefen`:
  `ruecklage.wertverlustOhneKauf`). Er steht für eine Sache; ohne die Angaben hätte er
  nichts, woran er misst.
- **Die Art lässt sich ändern** — gerechnet wird damit nichts. Wer
  auf Sparrate stellt, behält die Kaufangaben; sie ruhen.
- **Die Art selbst liest keine Rechnung.** Was ein Wertverlust anders rechnet, steht in
  drei gewöhnlichen Feldern, die die Anwendung beim Speichern setzt (unten).

## Vom Wert zurück: der Anfangsbestand (Migration 88)

Ein Wertverlust fragt drei Dinge — Wert, Stichtag, Haltbarkeit — und nichts sonst. Daraus
rechnet `wertverlustplan` (`wertverlust.ts`) auf den Beginn der Rücklage:

Beispiel: 1.200 am 15.03.2024, hält 60 Monate; die Rücklage wird am 20.11.2026 angelegt,
32 volle Monate später.

| Feld | Wert | sagt |
|---|---|---|
| `anfangsbestand` | 640 | was die Sache vor dem Beginn schon verloren hat |
| `ziel` | 560 | was sie ab dem Beginn noch verliert |
| `fristMonate` | 28 | wie lange sie ab dem Beginn noch hält |

Die Rate ist damit 20 im Monat, wie von Anfang an, und der Stand folgt dem Wertverlust.

- **Der Anfangsbestand ist ein Bestand, keine Zuführung** (`Ruecklage.anfangsbestand`,
  Spalte `anfangsbestand`): er steht im Stand und im Anspruch auf das Konto, aber KEIN
  Monat kostet ihn — auch kein vergangener. Als Rate nachgetragen (ein Beginn am
  Stichtag) hätte er jeden Monat seit dem Stichtag belastet, und abgeschlossene Monate
  zeigten andere Zahlen, nur weil heute jemand etwas einträgt.
- **Er steckt an EINER Stelle im Kern**: `ratenBis` zählt ihn zu jedem Monat dazu, auch
  vor dem Beginn (`Zyklus.anfang`). Dadurch bleibt die Rate jedes Monats der blosse
  Zuwachs, die Fortschreibung führt ihn als Übertrag des ersten Monats, und die max-Regel
  rechnet ihn von selbst als schon da: eine Entnahme zehrt zuerst ihn auf und kostet
  erst, was über ihn und die Raten hinausgeht. `anfangsbestand.test.ts` prüft jede Zeile.
- **Der Abschluss hält ihn fest** (`zyklus_anfang` an `ruecklage_ausbuchung`,
  `Ruecklagenzyklus.zyklusAnfang`), wie Ziel, Frist und Rate: sonst kosteten die Monate
  des abgeschlossenen Zyklus danach anders. Der neue Zyklus beginnt ohne ihn.
- **Ein Wertverlust wird bei jedem Speichern neu gerechnet** (`planFuer` in
  `ruecklagenPflege`): ein mitgeschicktes Ziel zählt nicht, und einer von vor dem
  Umbau — bei null begonnen — bekommt mit dem ersten Speichern seinen Anfangsbestand.
  Wer auf Sparrate stellt, verliert ihn. Ist die Sache schon nichts mehr wert, trägt die
  Rücklage nur ihn und legt nichts mehr zurück.
- **Liegt der Stichtag am oder nach dem Beginn**, ist er null — der Fall „Wert von heute".
- **Nach dem Abschliessen stehen die drei Angaben noch für die ALTE Sache.** Wer neu
  beginnt, trägt die neue im Dialog ein; von selbst wird nichts umgeschrieben.

**Auch ein Sparziel darf etwas mitbringen** (seit 2026-12-23, `ruecklageErstellen`): es beginnt in
der Vergangenheit, und was da schon angespart war, steht als Anfangsbestand. Eingetragen, nicht
gerechnet, deshalb behält ihn jedes Speichern, auch das der alten Maske. Zwei Dinge dazu:

- **`ziel` ist auch hier nur, was die Raten vom Beginn an bringen sollten.** Alles zusammen sagt `zielGesamt`: 600 schon
  da, 2400 gewollt → `ziel` 1800. Geschafft ist es im `zielmonat`, dem Monat nach der letzten Rate.
- **`monatsRuecklageIm` liest die Reihe im gefragten Monat**, vor dem Beginn ist es null. So
  verlangt der laufende Monat nichts, was erst im Herbst gilt.

## Ein Wertverlust ohne Kategorie, mit der Buchung seines Kaufs (Migration 89)

**Ein Wertverlust hat keine Kategorie.** Er steht für EINE Sache; eine Kategorie fände
dagegen jede Ausgabe ihrer Art. Der Dialog zeigt das Feld bei einem Wertverlust nicht
(bei einer Sparrate ist es seit 2026-12-01 freiwillig). Drei Dinge folgen daraus:

- **Eine bestehende Kategorie bleibt, bis jemand sie löst.** Still weggenommen fielen die
  Ausgaben, die sie gefunden hat, zurück in ihre Monate — auch die früheren. Der Dialog
  nennt die Kategorie und bietet das Lösen ausdrücklich an, mit dieser Folge daneben.
- **Ohne Kategorie ist er kein Altbestand.** Ein Wertverlust wird immer abgeschlossen
  (`ruecklageAbschliessen` nimmt ihn ohne Kategorie, `ruecklageAusbuchen` weist ihn ab), und
  die Geschichte erkennt sein Abschliessen auch ohne Kategorie.
- **Über die Zuordnung findet er nichts** (`nimmtZuordnungenAn` nimmt einen Wertverlust
  ohne Kategorie aus). Was ihm gehört, ist die Buchung seines Kaufs.

**Die Buchung des Kaufs** (`Kaufangabe.buchungId`, Spalte `kauf_buchung_id`) wird im
Dialog gesucht (`kaufbuchungswahl`: Name, Betrag oder Datum — der Kauf liegt oft Jahre
zurück, eine Liste der jüngsten fände ihn nicht) und füllt Wert und Tag; beide bleiben
änderbar. Gewählt, gehört die Buchung dem Wertverlust, **ohne eine Entnahme zu sein**:

| | mit gewählter Kauf-Buchung |
|---|---|
| Budget ihrer Kategorie | zählt sie nicht |
| Kosten ihres Monats | nichts — die Sache kostet über die Raten |
| Stand der Rücklage | sinkt nicht um sie (er misst, was die Sache verloren hat) |
| Überleitung | führt sie unter den Entnahmen: Geld ging vom Konto, ohne Kosten zu sein |

Dafür hat die Zuständigkeit eine eigene Art (`kauf` in `zustaendigkeit.ts`), die vor
allem anderen kommt und der ganzen Buchung gilt; die Einordnung führt sie als
`ruecklage` mit `kauf: true`, und `ruecklagenEntnahmen` lässt sie aus. Als gewöhnliche
Entnahme sänke der Stand um den ganzen Kaufpreis, und „ein Verkauf müsste bringen" wäre
Unsinn.

- **Sie ändert einen vergangenen Monat**, wenn sie in einem liegt: er kostet den Kauf
  nicht mehr. Das ist der Zweck und geschieht nur durch eine ausdrückliche Wahl; der
  Hinweis am Feld sagt es. Was die Sache vor dem Beginn der Rücklage verloren hat,
  kostet dann keinen Monat (der Anfangsbestand, oben).
- **Nur eine Ausgabe ohne Gegenbein, und jede nur einmal** (`kaufbuchungPruefen`); eine
  Vertragszahlung steht nicht zur Wahl — sie bleibt Fixkosten.
- **Sie wirkt nur an einem Wertverlust.** Auf Sparrate gestellt, ruhen Wert, Tag und
  Haltbarkeit; die Buchung fällt weg — eine ruhende Verknüpfung sähe niemand mehr.
- **Der Abschluss hält sie fest** (`zyklusKaufBuchungId`, wie den Anfangsbestand): beginnt
  die Rücklage für die nächste Sache neu, bleibt der alte Kauf, was er war, und die
  Rücklage selbst trägt keine mehr. Beide Spalten verweisen mit `ON DELETE SET NULL` auf
  die Buchung — eine gelöschte nimmt nur die Verknüpfung mit.

## Zwei Kostenregeln, und wo jede gilt

| Regel | gilt für | rechnet |
|---|---|---|
| **max-Regel** (`zyklusKosten`) | jeden Zyklus ausser dem unten: den laufenden, jeden neuen Abschluss | Kosten bis M = max(Raten bis M, Entnahmen bis Ende M) |
| **alte Regel** (`altabschlussKosten`) | einen Zyklus, den VOR der Umstellung eine Ausbuchung mit verknüpfter Buchung abgeschlossen hat | jeder Monat seine Rate, im Kaufmonat dazu, was der Kauf über dem Angesparten am Abschlusstag lag |

Beides trifft nie im selben Zyklus zusammen. Die alte Regel bleibt, weil die max-Regel
das Ungedeckte in andere Monate verschöbe, sobald Kaufdatum und Abschlussmonat
auseinanderliegen. **Die Ergebnisrechnung führt alle in EINER Zeile** (`abschreibungen`,
angezeigt als „Rücklagen"), zusammengelegt in `core/ergebnis.ts`: Monatskarten,
Kostensicht, Bericht, Reichweite und Kennzahlen lesen dieselbe Zeile.

## Wie der Stand zählt

Die Rate eines Monats kommt erst im Folgemonat zum Stand (`ruecklagenstand`, wie
`sollRuecklage`), Entnahmen zählen bis zum Tag. Ein Budget mit Übertrag zählt anders —
sein Betrag steht am Ersten zur Verfügung —, und das ist einer der Gründe, warum es seine
eigene Rechnung hat. Das Konto einer Rücklage zählt zu den Rücklagenkonten, gleich
welcher Klasse (`ruecklagenKonten`): sie nennt es freiwillig und eigens dafür.

## Die Kennzahlen des Bereichs

| Kennzahl | zählt | warum so |
|---|---|---|
| Ziele gesamt | nur Rücklagen MIT Ziel, je `zielGesamt` (mit dem Anfangsbestand) | die anderen haben keins; ohne ihn läge das Soll irgendwann darüber |
| Soll heute | der Stand jeder Rücklage über null | was heute dasein sollte |
| Tatsächlich da | was die Kontobelegung ihnen zuteilt | EINE Rechnung für gedeckt, `ruecklagenDeckung` liest sie |
| Deckungsgrad | Tatsächlich da ÷ Soll mit Konto | ein Soll ohne Konto hat kein Gegenstück |
| Bedarf | `ruecklagenBedarf` (oben) | was die Rechnung diesen Monat verlangt |

`ruecklagenDeckung` hat EINE Liste (`posten`, je Rücklage eine). Die Budgets mit Übertrag
zählen seit Migration 90 in keiner dieser Kennzahlen. Liegt eines auf demselben Konto wie
eine Rücklage, geht sein Anspruch als `weitere` in die Verteilung ein — sonst wäre dasselbe
Geld zweimal verteilt —, aber in keine Summe. Der Satz „nur Rechnung" steht, wenn keine
Rücklage ein Konto nennt.

**Der Bereich sagt, MIT WEM geteilt wird** (seit 2026-12-01). `ruecklagenDeckung` gibt die
weiteren Ansprüche mit heraus (`weitere`, je Anspruch mit dem gedeckten Teil) und die Summe
derer, die auf einem Konto liegen, auf dem eine Rücklage nicht voll gedeckt ist
(`teiltMit`). Was diese Ansprüche SIND, weiss die Deckung nicht; sie kennt nur „keine
Rücklage". An drei Stellen steht es:

| wo | was dabeisteht | woher |
|---|---|---|
| Kennzahlen („Wo die Rücklagen stehen") | ein Satz, sobald `teiltMit` > 0: auf denselben Konten ist auch Geld für Budgets gebunden | `deckung.teiltMit` |
| „Wo das Geld liegt" | an jeder Zeile eines geteilten Kontos die Art, darunter wie viel für Rücklagen und wie viel für Budgets gebunden ist | `arten`, `hinweise` der Belegung, gesetzt von `BelegungTabelle` |
| Tacho | „nicht mitgezählt, für Budgets gebunden: …" | `ruecklagenStandWeitere` |

**Die Texte dafür liegen unter `konten.belegung.*`, nicht unter `ruecklagen.*`.** Der
Bereich bekommt neutrale Zahlen und einen Satz aus dem Namensraum der Belegung; ein
Use-Case oder ein Schlüssel der Budgets kommt nicht vor. Wer einen dritten Anspruch
einführt, ändert die Sätze dort und nicht hier (`../konten/CLAUDE.md`, „Was die Belegung
dazusagt").

## Der Rücklagenfluss ist DREI Zahlen, nicht eine

`core/ruecklagen/fluss.ts` beantwortet „was wird zurückgelegt" mit drei Werten, und keiner
davon ersetzt einen anderen:

| | woher | sagt |
|---|---|---|
| **Bedarf** | Σ Monatsraten (`ruecklagenBedarf`: mit Ziel null, sobald die Frist um ist; der Monat, in dem das Fenster beginnt) | was die Rechnung verlangt |
| **Plan** | Σ Umbuchungsregeln auf Rücklagenkonten | was du eingerichtet hast |
| **Eingegangen** (`ist`) | jede Einzahlung auf ein Rücklagenkonto im Fenster, Zinsen eingeschlossen; Umbuchungen nur, wenn sie nicht von einem anderen Rücklagenkonto kommen | was tatsächlich angekommen ist |

`planposten` nennt die Verträge hinter dem Plan; die Karte „Diesen Monat" zeigt sie unter
den drei Zahlen, damit die Summe nicht für sich steht. Im Plan zählt ein Vertrag, solange er läuft: ein gekündigter bis zu seinem Ende, ein
beendeter nicht mehr (`Zahlungsregel.vertragsende` gegen den Fensterbeginn).

Bedarf über Plan heisst: du legst zu wenig zurück, die Deckung wird schlechter, ohne dass
irgendwo etwas schiefgeht. Plan über Ist heisst: die Überweisung ist ausgefallen. Eine
Zahl allein könnte keine dieser Aussagen treffen.

**Wohin gerechnet wird, entscheidet `ruecklagenKonten`:** zurückgelegt ist, was von einem
liquiden Konto auf ein Konto der Klasse **Rücklage** geht — oder auf eines, dem eine
Rücklage zugeordnet ist. Die Zuordnung gehört dazu: allein über die Klasse sähe, wer seine
Rücklagen auf einem Konto der Klasse „Sparen" führt, keinen Eingang und einen Tacho auf
null. Dieselbe Menge misst der Tacho — den Kontostand der Rücklagenkonten, nicht die
Deckung: die Faustformel fragt nach dem Notgroschen, nicht danach, welchem Sparziel er
gehört.

**Der Tacho zählt Geld, das einem weiteren Anspruch gehört, NICHT mit** (seit 2026-12-04;
`ruecklagenStandOhneWeitere`). Liegt auf einem Rücklagenkonto auch Geld eines Budgets mit
Übertrag, ist es da, aber kein Notgroschen: der Tacho stellt gegen die Faustformel, was den
Rücklagen wirklich zur Verfügung steht. Abgezogen wird der Teil, den die Kontobelegung dem
weiteren Anspruch zurechnet (`ruecklagenStandWeitere`, sein GEDECKTER Teil) — dieser Bereich
kennt nur „weitere", das Wort Budget steht allein im Text der Belegung (`konten.belegung.*`).
Die Sparziele bleiben dagegen drin (entschieden 2026-12-04): sie sind das, wofür diese
Konten da sind; fremdes Geld dort ist es nicht. Der abgezogene Betrag steht weiter daneben,
sonst fehlte er im Vergleich mit dem Kontostand unbemerkt. Ein Budget auf einem Konto, das
kein Rücklagenkonto ist, berührt den Tacho nicht.

Bedarf und Plan sind **Monatsgrössen** und hängen nicht am Fenster; nur `ist` summiert über den
Zeitraum. Wer sie über mehrere Monate vergleicht, muss die ersten beiden hochrechnen — das
im Kern zu tun hiesse zu raten, wie viele Monate gemeint sind.

## Wo das Geld liegt — alle Konten auf einem Blatt

Die Karte im Bereich (seit 2026-11-16, `ui/ruecklagen/GeldJeKontoKarte`) zeigt je Konto,
das einen Anspruch trägt, dieselbe Belegung wie die Karte „Gebunden auf …" im
Kontoauszug — beide über `ui/bausteine/BelegungTabelle`. Die Sicht kommt aus
`application/ruecklagen/geldJeKonto.ts`, die Zahlen aus der Kontobelegung; ausgewählt wird
dort nur, auf welchen Konten eine Rücklage etwas beansprucht und welche auf keinem liegt.
Ein solches Konto steht mit seiner GANZEN Belegung da: ein Budget mit Übertrag, das sich
das Geld dort mit einer Rücklage teilt, steht mit seinem Namen dabei, sonst ginge „frei"
nicht auf — seit 2026-12-01 mit seiner Art an der Zeile und dem Satz darunter, wie viel
für wen gebunden ist. Ein Konto, auf dem NUR ein Budget liegt, steht weiter nicht hier,
sondern im Bereich Budgets („Wo das Geld der Budgets liegt").

Drei Entscheidungen:

- **Sie steht im Reiter „Geld und Konten"** (seit 2026-11-27), mit „Diesen Monat" und der
  Faustformel. Im ersten Reiter wird gearbeitet (anlegen, abschliessen); hier wird
  nachgesehen.
- **„Ohne Konto" ist ein eigener Abschnitt am Ende**: eine Rücklage ohne Konto oder mit
  einem gelöschten. Die Zeile öffnet den
  Dialog, in dem man das Konto einträgt.
- **Ein stillgelegtes Konto steht da, solange etwas darauf beansprucht wird** — das Geld
  liegt dort, ob das Konto noch geführt wird oder nicht.

## Der Verlauf im Monat eines Abschlusses

`ruecklagenFortschreibung` rechnet im Abschlussmonat BEIDE Zyklen: der alte bringt seinen
Übertrag und was er bis zum Abschlusstag trug, der neue, was er danach trug, und was der
alte am Abschlusstag noch hatte, steht als `abgeschlossen` am Monat (positiv frei geworden,
negativ das Minus). So geht der Monat auf: Übertrag + Zuführung − Verbrauch − abgeschlossen
= Rest, und der Rest ist der Stand des neuen Zyklus. Finge die Reihe dort bei null an,
zeigte der Monat Buchungen, die in keiner Zahl darüber vorkommen. Die Zeile im Verlauf sagt
dazu „abgeschlossen, frei geworden …" bzw. „im Minus abgeschlossen".

## Was nicht mehr hierher gehört

Der Bereich schlägt nichts vor, und er führt nichts, was weiterläuft: beides gehört seit
Migration 90 dem Budget mit Übertrag (`../budgets/CLAUDE.md`). Auch der Vorschlag „für eine
Hauptkategorie, in der nur selten etwas anfällt, dann viel" steht dort, weil er ein Budget
anlegt.

## Was die neue Oberfläche schreibt

Kennung und Änderung, nie die ganze Rücklage: `ruecklageAendern` (Name, Konto, Betrag, Ziel) und
`ruecklageUmstellen.ts` (Ersatz, Kategorie, Ziel oder fester Betrag, Ausbuchen, „Als Sparziel
führen"). Die zweite Datei rechnet nichts: sie liest den frischen Stand, setzt die Eingabe zusammen
und ruft `ruecklagenPflege`. Ein Wechsel der Art (Sparrate, Wertverlust) geht dort nicht.

## Wie der Umbau hierher kam (ADR-0006)

Fünf Pakete, die Migrationen 79 bis 81; Paket 5 kam ohne Migration aus. Was davon noch wirkt:

- **Migration 79** legte das Schema an (Sorte, `findet_ab`, `ruecklage_rate`,
  `ruecklage_zuordnung`), **80** überführte die freie Rate in die Reihe und liess jede
  laufende Rücklage von Hand mit Kategorie ab dem Tag der Umstellung finden, **81** machte
  aus jedem aufbauenden Budget eine Rücklage der Sorte `fortlaufend` mit derselben Id,
  ohne Fundanfang, mit der Betragsreihe als Ratenreihe und dem Namen der Kategorie.
  Abgeräumt wurde nur, was je Zeile geprüft überführt ist; ein Budget, dessen Id schon
  eine Rücklage trug, bleibt stehen, und `BudgetRepository.alle()` meldet es laut.
- **Die Probe** `src/umstellungsprobe.test.ts` rechnet drei Bestände (den Spielstand und
  zwei harte) in jedem Zustand — vor 80, nach 80, nach 81, beim Spielstand mit der echten
  SQL — gegen EINE Erwartung, die mit dem Code VOR der Umstellung erzeugt ist: jede Zeile
  der Ergebnisrechnung, die Einordnung jedes Anteils, Belegung, Deckung, Budgetstände,
  Monatsausblick. Seit 81 bringt sie das Ergebnis in die Form von damals (`inAlterForm`),
  rechnet aber nichts selbst.
- **Zwei Befunde werden nachgebildet und nicht behoben**, beide mit Test in
  `fundfenster.test.ts`: eine Kategoriebuchung VOR dem Beginn einer früheren aufbauenden
  ist eine Entnahme und kostet nichts; ein Kauf, den zwei Ausbuchungen nennen, zählt in
  beiden als ungedeckt. **Eine Abweichung** ist benannt (`../budgets/uebertrag.test.ts`): ein aufbauendes
  Budget ohne `start` (nur in einer von Hand geänderten Datei) zählt seine Ausgaben jetzt
  ab dem ersten Betragsmonat; vorher kosteten sie nie etwas.

- **Paket 5** brachte das Abschliessen (oben) und die Karte „Wartet auf Zuordnung" — ohne
  Migration: der Abschluss ist eine Zeile in `ruecklage_ausbuchung` ohne Buchung.

- **Migration 90** hat den Schritt von 81 für die Rücklage, die weiterläuft, wieder
  umgekehrt: sie ist ein Budget mit Übertrag (`../budgets/CLAUDE.md`). Die Umstellungsprobe
  rechnet jeden Bestand über 81 und 90 und stellt für den Vergleich nur wieder her, was
  der Umbau mit Absicht verschoben hat (die Zeile in der Ergebnisrechnung, die Summen der
  Deckung). Die Sätze oben, die von „fortlaufend" sprechen, beschreiben den Stand
  zwischen beiden Migrationen.

Noch offen ist, was der Entwurf als Paket 6 führt: die Spalte `ruecklage.rate`
abräumen, sobald sie nachweislich leer ist.