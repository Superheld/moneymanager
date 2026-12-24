# Konten — Belegung, Stilllegen, Vorschau

Gilt für alles, was den Stand eines Kontos verteilt, ein Konto aus dem Verkehr zieht oder vorausrechnet. Was überall gilt, steht in der `CLAUDE.md` des Projekts.

## Die Kontobelegung — wem das Geld auf einem Konto gehört

Die EINE Rechnung für „wie viel von diesem Stand ist für etwas bestimmt, und wie viel ist
frei" (`core/konten/kontobelegung.ts`, geladen über `application/kontobelegung.ts`).
Jede Anzeige, die danach fragt, liest sie — die Rücklagen-Deckung und
was je Konto frei ist. Wer etwas Neues einführt, das Geld auf einem
Konto beansprucht, liefert es dort als `Anspruch` an und rechnet nirgends selbst.

Wer daneben selbst rechnet, vergisst Ansprüche: eine Rücklagen-Deckung, die den GANZEN
Kontostand auf die Rücklagen verteilt, obwohl ein Budget mit Übertrag auf demselben Konto
denselben Euro beansprucht, sieht besser aus, als sie ist.

| Anspruch | in Höhe von | warum |
|---|---|---|
| Rücklage mit Konto | ihr Stand, wenn positiv: die Raten bis zum Vormonat minus dem, was sie seit ihrem Fundfenster über die Kategorie gefunden hat (`../ruecklagen/CLAUDE.md`) | das soll beisammen sein — was sie schon getragen hat, ist vom Konto weg |
| Budget mit Übertrag, mit Konto | sein Stand, wenn positiv: was sich bis zum laufenden Monat angesammelt hat, minus was es getragen hat (`../budgets/CLAUDE.md`) | sein Rest verfällt nicht, er liegt auf dem Konto und ist verplant |
| monatliches Budget | **keiner** | sein Rest verfällt und bleibt einfach auf dem Konto, ohne Kommentar |

**Zwei Dinge haben einen Anspruch, und `Anspruch` trägt trotzdem keine Art.** Die Rechnung
behandelt beide gleich; zusammengetragen werden sie an einer Stelle
(`application/kontobelegung.ts`), die auch sagt, wie jeder heisst.

Dieselbe Belegung lesen weitere Stellen, keine rechnet selbst: das Vermögen je Kontoklasse
(`bilanzJeKlasse`, für das Werkzeug `ueberblick` unter `/mcp`), die Rücklagen-Deckung und
`freiJeKonto.ts` (unten). **Je Konto gerechnet, dann addiert:** ein Überschuss auf dem einen Konto
deckt die Lücke auf dem anderen nicht, solange niemand umbucht. Über die Summe der Klasse gerechnet
verschwände genau die Unterdeckung, die man sehen soll. `frei` ist je Konto bei null gedeckelt; was
fehlt, steht als eigene Zahl daneben (`fehlt`).

### Was die Belegung dazusagt: Art und Hinweis

Die `Belegungssicht` trägt neben den Namen, was ein Anspruch ist (`application/kontobelegung.ts`):

| Feld | sagt |
|---|---|
| `arten` | was ein Anspruch ist (`ruecklage`, `budget`) |
| `hinweise[konto].geteilt` | Rücklagen UND Budgets beanspruchen das Konto, mit der Summe je Art |
| `hinweise[konto].tagesstand` | ein Budget liegt auf einem LIQUIDEN Konto: „gedeckt" und „frei" gelten nur für heute |

**Die anteilige Rechnung bleibt, wie sie ist** (entschieden 2026-12-01): reicht der Stand
nicht, ist jeder Anspruch zum selben Teil gedeckt, gleich ob Rücklage oder Budget.

**Der Tagesstand ist eine Einschränkung, keine Erklärung.** Der
Stand eines Budgets mit Übertrag ist reine Rechnung (Beträge minus Ausgaben); gehalten
wird er gegen den Kontostand von HEUTE. Auf einem Tagesgeld bewegt der sich selten, auf
einem Girokonto mit jeder Zahlung: am Tag nach dem Gehalt ist alles gedeckt, vor dem
Monatsende vielleicht nichts mehr, ohne dass sich am Budget etwas geändert hätte.
Gemessen wird trotzdem — die Alternative wäre, ein Budget auf einem Giro gar nicht
gegen einen Stand zu halten, und dann fehlte es in „frei".

**Der Anspruch einer Rücklage sinkt um ihre gefundenen Entnahmen** (`anspruchAm`,
`ruecklagenEntnahmenAus`). Vor ihrem Fundfenster (`findet_ab`) ist er schlicht das Soll.
Gefunden wird mit derselben Zuständigkeit wie im Verbrauch eines Budgets und in der
Ergebnisrechnung — eine Rücklage im Minus beansprucht nichts. Wer die Belegung aufruft, gibt
deshalb die Budget-Sicht MIT den Rücklagen herein (`zustaendigkeitssichtMit`,
`anspruchsbestand` in `application/kontobelegung.ts`).

Reicht der Stand nicht, wird **anteilig** verteilt, über alle Ansprüche gleich, ohne
Reihenfolge. `budget.kontoId` heisst nur eines: hier liegt das Geld des Budgets, bis es
ausgegeben ist.

## Was wirklich frei ist

`core/freiJeKonto.ts` (geladen über `application/freiJeKonto.ts`) sagt je geführtem Konto,
was bis zum Monatsende keinem gehört (entschieden 2026-12-23):

    frei = Stand − Zurückgelegtes − offene Verträge − offene monatliche Budgets

Das ist eine andere Frage als das `frei` der Belegung oben, das nur das Zurückgelegte
abzieht; Stand und Zurückgelegtes liest die Rechnung von dort. **Die Probe auf jede
Änderung: eine erwartete Zahlung zu buchen ändert `frei` nicht.** Dazu gilt:

- **Eingänge zählen nicht**, auch keine vorgemerkten; sie stehen daneben (`erwartet`).
- **Eine geplante Umbuchung ist beim abgebenden Konto ein Abzug.** Beim Zielkonto wird sie
  nur auf den Monatsbetrag eines Budgets mit Übertrag angerechnet (`unterwegs`): das
  beansprucht ihn ab dem Ersten, und ohne die Anrechnung ginge er auf beiden Konten ab. In
  der Summe der liquiden Konten hebt sich eine Umbuchung zwischen zweien von ihnen auf.
- **Vormerkungen gehen ab**, einmal: erkennt ein Vertrag sie, ist seine Rate erledigt.
- **Was kein geführtes Konto hat, steht unter `ohneKonto`** und in keinem `frei`.

Wo die Rechnung von der Liquiditätsvorschau (unten) abweicht und warum, steht im Kopf der
Datei im Kern.

## Ein Konto stilllegen — und der einzige Weg, einen Beleg loszuwerden

Seit 2026-09-13 trägt `zahlungskonto` die Spalte `aktiv` (Vorgabe 1, im Typ optional mit
„fehlend heisst JA" — dieselbe Form wie `budgetrelevant`, aus demselben Grund).

Der Grund: **ein Konto, in das je importiert wurde, lässt sich nicht einfach löschen.** Drei
Fremdschlüssel auf `zahlungskonto` stehen auf NO ACTION, und einer davon ist der, an den
niemand denkt — `umsatz_verarbeitung.zahlungskonto_id` hängt an JEDER importierten Zahlung,
auch an den verbuchten und den verworfenen. Die Buchungen zu löschen befreit das Konto nicht
(der Verweis darauf steht auf SET NULL), und einen anderen Weg, eine Importzeile zu löschen,
als den unten gibt es im ganzen Programm nicht. Was sonst ankommt, ist „FOREIGN KEY
constraint failed", eine Meldung, die nichts sagt.

**Die Spalte ist eine SICHT auf die Gegenwart und keine Rechenregel**, und daran hängt
alles Weitere. Gefragt wird über `istAktiv`; was sie beantwortet, ist „kann man hier noch
etwas tun" — nie „zählt es mit". Die Regel, nach der jede Aufrufstelle entscheidet, ist
die Zeitrichtung:

| | stillgelegtes Konto |
|---|---|
| **Rückblick** — Monatsergebnis, Budgetstände, Analyse, Buchungen, Abgleich | zählt und zeigt **unverändert** |
| **Vorausschau** — Liquiditätsvorschau | **draußen**, und der Filter steht im KERN |
| **Auswahl und Handlung** — Buchungsmaske, Umbuchungsziel, Bankabruf, Bankkonto verknüpfen | **draußen** |
| Vermögen | zählt mit, unter seiner Klasse |
| Bereich Konten | sichtbar, markiert, mit dem Weg zurück |

Vier Dinge darin, die Entscheidungen sind und keine Rechenschritte:

- **Das Monatsergebnis behält sie.** Wer nach
  einem Bankwechsel sein altes Girokonto stilllegt, verlöre sonst rückwirkend den größten
  Teil seines Ist der letzten Monate — Plan bliebe stehen, Ist fiele auf fast null. Dasselbe
  gilt für `liquideMittelReal`, wo Saldo und Buchungen ohnehin mit derselben Liste filtern
  müssen.
- **`liquideMittel` filtert NICHT, `liquiditaetsvorschau` schon.** Der Unterschied ist wieder
  die Zeitrichtung: ein Bestand lässt sich sinnvoll mit und ohne stillgelegte Konten bilden
  („was ist da" gegen „was kann ich ausgeben"), eine Vorausschau nicht. Deshalb liegt der
  Filter dort im Kern und hier nicht.
- **Das Vermögen bleibt unberührt.** Gefragt ist „was existiert", und Restgeld auf einer aufgegebenen Kasse
  existiert. Es herauszurechnen liesse Vermögen verschwinden, ohne dass es irgendwo
  auftauchte.
- **Eine Auswahl bietet nur geführte Konten an, und dazu das schon Gewählte.** Sonst fände eine Buchung, die auf einem
  stillgelegten Konto liegt, ihr eigenes Konto in der Auswahl nicht mehr — das Feld stünde
  leer oder zeigte ein anderes, und beim nächsten Speichern wäre die Buchung umgezogen.

**Die Spalte hat einen EIGENEN Schreibweg** (`aktivSetzen`) und steht nicht in `speichern`.
`kontoAnlegen` dient auch dem Bearbeiten (mit `id`, über das ON CONFLICT) und baut ein Konto
ohne dieses Feld: mitgeschrieben holte jedes Umbenennen ein stillgelegtes Konto still zurück
in die Gegenwart.

### Ein Konto loswerden — EIN Weg, ein Blatt

Es gibt genau einen Weg dafür („Konto auflösen"), in jedem Zustand derselbe
(`ui/neu/konten/KontoWeg.tsx`). Das Blatt bietet an, was gerade möglich ist:

| Zustand des Kontos | was es anbietet |
|---|---|
| geführt, etwas hängt dran | **Stilllegen**, und den Satz, dass endgültig löschen erst danach geht |
| geführt, nichts hängt dran | Stilllegen **und Löschen** |
| stillgelegt | **Wieder aufnehmen** und **Endgültig löschen** |
| etwas von der Bank liegt darauf | nur Stilllegen bzw. Wieder aufnehmen, und den Satz, warum es kein Löschen gibt |

**Ein Konto mit Buchungen von der Bank lässt sich nie löschen** (seit 2026-12-24, `konto.bankBleibt`):
was die Bank geliefert hat, wird nie gelöscht (`src/application/buchung/CLAUDE.md`), und das Konto
nähme es mit. `Kontoloeschung.vonDerBank` zählt dafür auch früher verworfene Zeilen. Das hält der
Use-Case, für beide Löschwege.

Die Zeile dorthin verspricht kein Löschen: ein Knopf, dessen Normalfall eine Absage ist, gehört
nicht in eine Liste. Dass Stilllegen die milde Fassung ist, steht im Blatt; sonst müsste man es
durch Ausprobieren finden.

Die **Abfolge** ist Absicht: das endgültige Löschen gibt es nur am stillgelegten Konto. So
ist Stilllegen die vorgegebene Antwort und das Zerstörende eine zweite, eigene Handlung;
stünden beide gleichberechtigt da, gewänne der kürzere Weg, auch dann, wenn der andere
gemeint war. Durchgesetzt an der Anwendungsgrenze UND in der Oberfläche.

**Ein LEERES Konto darf direkt gehen**, und das ist die eine Ausnahme von der Abfolge: sie
ist dafür da, eine GESCHICHTE nicht versehentlich wegzuwerfen. Gibt es keine, schützt sie
nichts und kostet nur einen Umweg.

`kontoloeschung` zählt, was am Konto hängt, und trennt **Sperren** von **Folgen**: die drei
oben verhindern das Löschen, ein Budget oder eine Rücklage verliert nur einen Verweis. Beides
in einen Topf zu werfen liesse den Dialog behaupten, man müsse sie erst wegräumen — und wer
das tut, hat umsonst gearbeitet.

Vier Dinge am Löschweg selbst, der nur noch Konten ohne Bankbuchungen trifft (`adapters/persistence/sqliteKontoentfernen.ts`):

- **Erst lesen, dann schreiben.** `inTransaktion` nimmt eine fertige Liste; ein SELECT
  dazwischen gibt es nicht. Das ist hier ohnehin die bessere Form — ein
  `DELETE … WHERE id IN (SELECT … FROM umsatz_verarbeitung)` löscht per CASCADE aus genau der
  Tabelle, aus der die Unterabfrage liest.
- **Die Belege gehen über `COALESCE(zahlung_id, id)`**, damit ALLE Fassungen einer Zahlung
  mitkommen und nicht nur die namengebende — eine Zahlung ohne ihren ersten Beleg wäre eine,
  deren Herkunft niemand mehr feststellen kann.
- **Jede gelöschte Buchung bekommt ihren Journaleintrag**, denselben Weg wie
  `ledger.loeschen` (`standLesen` und `journalAnweisung` sind dafür exportiert statt
  nachgebaut — das Journal hat einen Schreibweg, und eine zweite Fassung driftet).
- **Das überlebende Gegenbein einer Umbuchung wird GELÖST, nicht mitgelöscht.** Es liegt auf
  einem Konto, das jemand weiterführt. Mit Journaleintrag, denn eine Buchung, die still ihre
  Paarung verliert, ist später nicht zu erklären; `transfer_id` trägt keinen Fremdschlüssel
  und bliebe sonst als Verweis auf ein Paar stehen, das es nicht mehr gibt.

## Die Liquiditätsvorschau zieht ZWEI Linien

`core/liquiditaet.ts` rechnet je Konto den Stand über die nächsten Tage vor — und
zwar zweimal, weil die beiden Linien Verschiedenes bedeuten:

| | enthält | heisst |
|---|---|---|
| **fest** | nur datierte Verpflichtungen (Vertragsraten, geplante Umbuchungen) | ein SICHERES Minus — daran ändert Sparsamkeit nichts |
| **erwartet** | dazu den Budgetrest, gleichmässig über die Tage verteilt | erst mit dem üblichen Verbrauch; hier hat man noch die Wahl |

Nur die feste warnte zu spät (die meisten Engpässe entstehen aus dem Alltagsverbrauch),
nur die erwartete zu oft — und eine Warnung, die jeden Monat einmal aufleuchtet und sich
von selbst erledigt, liest nach dem dritten Mal niemand mehr.

Drei Dinge, die dabei Entscheidungen sind und keine Rechenschritte:

- **Ein Budget ist keine Fälligkeit.** Es sagt „höchstens 400 im Monat", nicht „am 14.
  gehen 400 ab". Gleichmässig zu verteilen ist die neutrale Annahme — nicht die
  schlimmste (alles am Monatsanfang), nicht die beste (alles am Ende). Im laufenden Monat
  zählt nur der noch offene REST: was schon ausgegeben wurde, steht bereits im Kontostand.
- **Ein Budget mit Übertrag zählt nicht mit.** Sein Betrag wird nicht ausgegeben, er bleibt
  liegen — sie mitzurechnen hiesse, Geld abfliessen zu lassen, das auf dem Konto bleibt.
- **Eine geplante Umbuchung wirkt auf BEIDEN Konten**, als Abfluss und als Zufluss. Nur
  die eine Seite zu rechnen liesse ausgerechnet das Rücklagenkonto nach Handlungsbedarf
  aussehen, auf das gerade eingezahlt wird.

**Eine Fälligkeit, die schon gebucht ist, fällt aus beiden Linien** (seit 2026-12-04).
Der Kontostand trägt sie bereits; zöge die Vorschau sie noch einmal ab, stünde das Konto am
Tag der Abbuchung — oder in den Tagen davor, wenn die Bank früher einzieht — um eine ganze
Rate zu tief. Für eine Einnahme, die schon da ist, und eine geplante Umbuchung (auf beiden
Konten) gilt dasselbe. Was „gebucht" heisst, ist keine eigene Regel der Vorschau:

- **Die Zuordnung zum Vertrag entscheidet, ob** (`vertragJeBuchung`). Eine Buchung ohne Zuordnung erledigt nichts, auch wenn Betrag
  und Tag passen — dieselbe Haltung wie in der Ergebnisrechnung.
- **Die nächstgelegene Fälligkeit entscheidet, welche** (`gebuchteFaelligkeiten` in
  `core/vertraege/faelligkeit.ts`, über `naechstgelegeneFaelligkeit` — dieselbe Messung
  wie im Zuordnungsvorschlag). Nur Zahlungen in der Richtung der Regel zählen; eine
  Erstattung ist keine Rate.
- **Zwei Grenzen:** eine Zahlung, die mehr als einen halben Takt zu spät kommt, begleicht
  ihre Fälligkeit nicht mehr, und im Voraus zählt sie höchstens ein halbes Vierteljahr
  (`src/core/vertraege/CLAUDE.md`, „Was noch aussteht, sagt eine Rechnung").

**Eine Rate, die als Vormerkung schon im Startwert steckt, fällt ebenso heraus** (seit
2026-12-04). Die Vormerkung ist keine Buchung und trägt keine Zuordnung; zugerechnet wird
sie deshalb über die ERKENNUNG des Vertrags (`vertragFuerVormerkung`, mit `passtZu` —
dieselben Merkmale, an denen er seine Buchungen erkennt: Empfänger, Verwendungszweck,
Betragsspanne, Zeitraum, Fälligkeitsfenster, Konto). Danach gilt dieselbe Messung wie
für eine Buchung: die nächstgelegene Fälligkeit ist erledigt, ohne Datum an der
Vormerkung gemessen an heute. Drei Dinge daran:

- **Nie über Betrag und Tag allein.** Eine Vormerkung, die zufällig so hoch ist wie eine
  Rate, ist eine andere Zahlung — dann gehen beide ab.
- **Genau EIN Vertrag muss sie erkennen.** Bei einer Buchung wählt `besser` unter
  mehreren Regeln, und ein Fehlgriff steht sichtbar an der Buchung. Diese Zurechnung
  steht nirgends und wird nicht gespeichert; wo zwei Verträge passen, geschieht nichts.
- **Gläubiger-ID und Umbuchung** (seit Migration 91). Die Vormerkung trägt die
  Gläubiger-ID und die IBAN der Gegenseite, wenn die Bank sie liefert (dieselben Quellen
  wie bei der Buchung, `zuVormerkung`). Damit erkennt sich ein Vertrag, der nur an der ID
  hängt, über dieselbe `passtZu`. Eine geplante Umbuchung wird am Weg erkannt: ist die
  Gegen-IBAN die eines ANDEREN eigenen Kontos, gilt `umbuchungsregelFuer` wie für das
  abgehende Bein einer Buchung (Weg, genau der Betrag, Termin) — dazu braucht die Rechnung
  die Konten (`Erledigungseingabe.konten`). **Was die Bank nicht liefert, wird nicht
  erraten:** ohne ID bzw. ohne eigene Gegen-IBAN bleibt es dabei, dass die Rate an ihrem
  Termin ein zweites Mal abgeht, bis die Bank sie bucht.

**Eine überfällige Rate bleibt in beiden Linien** (seit 2026-12-04). Projizierte die
Vorschau erst ab heute, käme eine Fälligkeit von gestern ohne Buchung nicht mehr vor, und
der Stand sähe bis zur Abbuchung um eine Rate zu gut aus. Angesetzt wird deshalb, was vor
heute fällig war und weder gebucht noch vorgemerkt ist: auf HEUTE, den frühesten Tag, an dem
es noch abgehen kann, und im Posten mit seinem eigentlichen Termin (`ueberfaelligSeit`, in
der Kurve „überfällig seit …").

- **Die Grenze nach hinten ist ein halber Takt** und folgt aus der Messung oben:
  überfällig ist die Fälligkeit, der eine Zahlung von HEUTE zugerechnet würde
  (`ueberfaelligeFaelligkeit`). Liegt heute schon näher an der folgenden, zählte keine
  Zahlung mehr für die alte — sie könnte nie mehr als erledigt gelten. Es ist deshalb
  höchstens eine je Vertrag.
- **Nichts vor dem Beginn des Vertrags und nichts nach seinem Ende.**
- **Was das kostet:** ein Vertrag, dessen Zahlungen ihm nicht zugeordnet sind (die
  Erkennung greift nicht, niemand hat bestätigt), steht nach jedem Termin einen halben
  Takt lang als überfällig da und drückt den Stand um eine Rate — obwohl bezahlt ist.
  Das ist dieselbe Lücke, die den Vertrag in der Übersicht als „offen" zeigt, und sie
  schliesst sich an derselben Stelle: an der Zuordnung.

**Welche Fälligkeit offen ist, entscheidet EINE Rechnung** —
`core/vertraege/offeneFaelligkeiten.ts` (`erledigteFaelligkeiten`,
`offeneFaelligkeiten`). Die Liquiditätsvorschau fragt sie, und ebenso die Vorschau der
Übersicht („Was noch kommt", `vorschauAlleKonten`, seit 2026-12-04 in derselben Datei).
Ins Konto-Register (`buchung/kontoregister.ts`) gehört sie nicht: ob etwas gebucht ist, sagt
die Zuordnung zum Vertrag, und die Buchung kennt keinen Vertrag über sich — eine schon
gebuchte Rate stünde dort noch einmal als kommend da. Das Register führt nur das Gebuchte.
**Die Vorschau der Übersicht zeigt die Vormerkungen als „vorgemerkt" (seit 2026-12-05),
zieht sie aber NICHT aus der Summe ab.** Der Stand neben ihr kommt aus den Buchungen
(`staendeJeKlasse`) und enthält keine Vormerkung — die Zahlung geht von dort noch ab. Nähme
man eine vorgemerkte Rate aus der Liste, verschwände sie ganz, obwohl das Geld im gezeigten
Stand noch liegt. Die Zurechnung ist dieselbe wie oben (`vertragFuerVormerkung`,
nächstgelegene Fälligkeit), aber ihre Wirkung die umgekehrte: die Vormerkung ERSETZT die
offene Rate in der Zeile (Tag und Betrag der Bank statt der der Regel, eine Zeile, nicht
zwei); erledigt wird nichts, `erledigteFaelligkeiten` wird dort ohne Vormerkungen gefragt.
Was keine offene Fälligkeit trifft, steht als eigene Zeile da; `INFO` fehlt. Die
Liquiditätsvorschau macht es anders, weil ihr Startwert die Vormerkungen schon abzieht.

**„Stand heute" und der erste Punkt der Kurve sind nicht dieselbe Zahl.** Die Spalte
zeigt den Stand, bevor fällt, was heute noch fällig ist (`start`); die Reihe beginnt mit
dem Stand am ENDE von heute (`tage[0]`).

Und die Grenze der Auskunft: **was nicht gemeldet wird, ist
nicht „geprüft und in Ordnung", sondern „läuft im gerechneten Fenster nicht ins Minus".**

Gezeigt wird sie im Ausblick der Analyse nach Wochen, für ein Konto oder alle für den Alltag, und
am Konto selbst (`geldausblick`, `kontowochen`). Eine Warnung ganz oben in der Übersicht ist
verworfen: rot gerahmt zu melden, welche Konten ins Minus laufen, ist zu laut für eine Seite, die
sagen soll, wie man dasteht. Dafür trägt jede `Kontovorschau` ihre Reihe (`tage`, mit dem
Budgetanteil je Tag) und ihre datierten Posten (`posten`, je Regel benannt).

**Nach Wochen fasst `core/geldJeWoche.ts` dieselbe Reihe zusammen** (Montag bis Sonntag, die
erste ab heute, die letzte bis zum Ende des Fensters), je Konto und als Summe
(`application/geldwochensicht.ts`). Sie rechnet nichts neu: jeder Stand ist ein Punkt aus
`tage`, und jede Woche trägt ihre Tage. Neben dem Stand am Ende steht der tiefste Tag der
Woche — ein Minus am Mittwoch, das ein Eingang am Freitag ausgleicht, sieht man dem Sonntag
nicht an. Der Budgetanteil der ersten Woche zählt nur die Tage ab heute; was davor
ausgegeben wurde, steckt schon im Stand.

## Welche Konten zur Vorsorge zählen, wählt man dort

Das Blatt `VorsorgeWahl` (`ui/neu/vermoegen/VorsorgeWahl.tsx`) setzt an einem Konto dessen KLASSE.
Es ist **kein zweites Feld** neben ihr, sondern ein zweiter Ort, sie zu setzen, und ein Konto gehört
weiter zu genau einer. Ein weggenommenes fällt auf `liquide`, die eine Klasse, die sicher nicht zur
Vorsorge zählt (`application/konten/kontenbereich.ts`).

Bereiche gibt es nur dort, wo an der Klasse eine Grenze hängt (`istRuecklagenkonto`,
`istVorsorgekonto`). Budgets haben keine Auswahl: ein Budget zählt jede Ausgabe seiner
Kategorie, gleich von welchem Konto. Wer eine Auswahl baut, die nichts an der Klasse
ändert, hat wieder zwei Antworten auf dieselbe Frage.
