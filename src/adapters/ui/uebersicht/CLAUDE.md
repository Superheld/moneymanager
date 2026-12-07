# Übersicht — was sie rechnet

Gilt für die Übersicht. Die Grenze zur Analyse steht in der `CLAUDE.md` des Projekts unter „Die App in zehn Bereichen“. Was überall gilt, steht in der `CLAUDE.md` des Projekts.

**Ganz oben steht „Damit die Zahlen stimmen"** (`EinrichtungKarte.tsx` auf
`core/einrichtung.ts`), und nur, solange etwas fehlt. Die Karten darunter rechnen auch
ohne Verträge und Budgets, zeigen dann aber alles unter „Ungeplant" — richtig gerechnet
und beim ersten Öffnen nicht zu deuten. Drei Dinge daran:

- **Fragen statt Fachwörter.** Der Schritt heisst „Was kommt und geht jeden Monat
  fest?", das Fachwort steht erst im Knopf, der in den Bereich führt.
- **Sie merkt sich nichts.** Erledigt ist, was im Bestand da ist. Ein gespeicherter
  Haken bliebe stehen, wenn jemand das einzige Budget wieder löscht.
- **Rücklagen sind freiwillig** und halten die Karte nicht offen; ohne ein Feld zum
  Wegklicken stünde sie sonst für jeden da, der keine führt.

**Sie kommt nach einem Abruf nicht wieder** (seit 2026-12-01). Der Schritt „Wofür war das
Geld?" ist erledigt, sobald eine Zahlung eine Kategorie trägt. Bis dahin verlangte er,
dass in den letzten Monaten keine ohne Kategorie dasteht — und weil jeder Abruf solche
bringt, stand die Karte in einem längst eingerichteten Haushalt dauerhaft oben. Neue
Zahlungen einzusortieren ist laufende Arbeit, keine Einrichtung.

**Schmal (unter 700 px) steht der laufende Monat ganz oben** (seit 2026-11-22), und die
Karte darunter als EINE Zeile („3 von 6 erledigt ▸"), die aufklappt — vor den beiden
kommenden Monaten. Am Handy nahm die ganze Liste zwei Bildschirmhöhen, bevor die erste
Zahl kam, und wer die App öfter als einmal öffnet, will zuerst wissen, wie der Monat
steht. Drei Dinge daran:

- **Was eingeklappt wird, folgt den „Drei Rängen"** (`../CLAUDE.md`). Die Fragen und ihr
  Warum sind Erklärung. Der Satz zu Zahlungen ohne Kategorie ist eine Einschränkung — er
  sagt, dass „Ungeplant" darüber Zahlungen enthält, die woanders hingehören — und steht
  deshalb offen unter der Zeile, solange sie zu ist.
- **`useSchmal` statt CSS**, weil sich das Markup ändert: die Karte wird zur Zeile und
  rückt zwischen die Monatskarten (`unterDemLaufenden` an `ErgebnisKarten`). CSS könnte
  sie umsortieren, aber nicht einklappen.
- **Ohne Monatskarte bleibt sie oben und offen** — ganz am Anfang trägt sie den leeren
  Zustand darunter, und eine eingeklappte Zeile über einer Karte ohne Knopf wäre ein
  Weg, den man erst suchen muss.

Breit ändert sich nichts: oben, vollständig, wie bisher. Geprüft in `schmal.test.tsx`.

**Ihr nächster offener Schritt steht auch am Ende des Imports** (seit 2026-11-15): der
Kern nennt ihn (`naechster` am Einrichtungsstand), die Zeile je Schritt liegt deshalb in
`bausteine/Einrichtungsschritt.tsx`. Einzelheiten in `../CLAUDE.md` unter „Leere Zustände".

**Die Monatskarten sind eine Ergebnisrechnung** (seit 2026-11-15, `ErgebnisKarten.tsx`
auf `core/ergebnis.ts`), und seit 2026-11-22 **nach Fälligkeit**: sie zeigen, was im
Monat ANSTEHT. Die Begriffe dazu stehen in `src/core/CLAUDE.md` unter „Auszahlung und
Kosten".

**Ein Vertrag steht im Monat seiner Fälligkeit mit dem ganzen Betrag** — ein Vertrag
über 90 € je Quartal mit 90 in einem Monat und in den beiden anderen gar nicht. Bis
dahin stand er anteilig da, mit 30 in jedem Monat und dem Zusatz „1/3 der Zahlung". Das
ist die richtige Antwort auf „was kostet ein Monat", aber nicht auf die Frage, mit der
man die Übersicht öffnet: was steht an, womit muss ich planen. Gerechnet wird dafür
nichts Eigenes: die Übersicht fragt den Kern mit `nachFaelligkeit` (`ErgebnisOptionen`
in `core/ergebnis.ts`). Das Register **Planrechnung** der Analyse (zwölf Monate,
`analysePlanrechnung`) fragt seit 2026-12-01 genauso — es trug die anteilige Rechnung
neun Tage lang weiter, und zwölf gleich grosse Monate sagten dort nichts. Anteilig
bleiben die Rechnungen über vergangene Monate: Kostensicht, Bericht, Reichweite.

Was „nach Fälligkeit" je Zeile heisst:

| Zeile | nach Fälligkeit |
|---|---|
| Einnahmen | wie bisher — sie wurden nie verteilt |
| Verträge | ganz im Monat der Fälligkeit (Plan) bzw. der Zahlung (bisher); dazwischen kein Posten |
| Budgets | wie bisher — ein Betrag je Monat hat keine Fälligkeit |
| Ungeplant | wie bisher — gebucht ist gebucht |
| Rücklagen | wie bisher, mit ihrer Rate — sie IST das, was der Monat zurücklegt |
| Vorsorge | wie bisher: mit Ziel dessen Rate, ohne Ziel die Überweisung im Monat |
| Tilgung | folgt dem Vertrag: höchstens das, was er im Monat kostet — im Monat dazwischen nichts |
| Und auf dem Konto? | geht weiter exakt auf; die Zeile „Verträge: gezahlt statt anteilig" fällt weg, weil gezahlt und gezeigt dasselbe sind |

Drei Stufen, jede mit ihrer Zwischensumme, weil jede eine eigene Frage beantwortet:

| Stufe | Zeilen | beantwortet |
|---|---|---|
| nach den Pflichten | Einnahmen − Fixkosten | was bleibt, bevor ich etwas entscheide |
| was der Alltag übrig lässt | − laufende Kosten − Ungeplantes | wie ich diesen Monat gewirtschaftet habe |
| bleibt wirklich frei | − Rücklagen − Vorsorge − Tilgung | was ich ausgeben kann, ohne mir etwas vorzumachen |

**Eine Zwischensumme steht nur da, wenn danach noch etwas abgeht.** Ohne Rücklagen und
Vorsorge wäre die zweite dieselbe Zahl wie das Ergebnis darunter.

**Rücklagen stehen mit ihrer RATE da**, in „bisher" wie in „geplant". Was aus ihnen
bezahlt wurde, ist eine Entnahme: sie steht am Posten daneben und in der Überleitung,
nicht in den Kosten. Reicht eine Rücklage über die Kategorie nicht, zählt das Ungedeckte
als Kosten des Monats (`zyklusKosten` in `core/ruecklagen/topf.ts`, die max-Regel je
Zyklus).

**Eine laufende Rücklage steht auch ohne Rate da** (seit 2026-12-04): als Posten ohne
Betrag (`ErgebnisPosten.ohneRate`, der Betrag ein Gedankenstrich), weil sie sonst aus der
Liste verschwände und sich las, als gäbe es sie nicht mehr. Ist der Grund, dass ihr Ziel
zurückgelegt ist, steht „✓ Ziel erreicht" daneben (`zielErreicht`; Zeichen UND Wort, nie
Farbe allein) — nur an einer Sparrate: das „Ziel" eines Wertverlusts ist der Wert, den
die Sache noch verliert, und niemand hat es als Ziel eingetragen. Vor ihrem Beginn gibt es
sie in dem Monat nicht, und eine abgeschlossene oder beendete Rücklage ist keine laufende.
Keine Summe ändert sich durch den Posten.

**Ein Budget mit Übertrag steht in der Zeile „Budgets"** (seit Migration 90), und liest
sich dort wie eine Rate: sein Betrag als Kosten, was daraus bezahlt wurde, daneben
(`uebertrag` am Posten; die Karte nimmt dafür den Posten mit Namen statt des Balkens
„Verbrauch gegen Rahmen"). Von 2026-11-15 bis dahin stand es in der Zeile „Rücklagen".
Die Summe des Monats ist dieselbe; „was der Alltag übrig lässt" ist um seine Kosten
kleiner.

**Fixkosten sind, was einem Vertrag ZUGEORDNET ist.** Die alte Karte fand die Zahlung zu
einem Plan-Posten über Betragsnähe; jetzt entscheidet die Vertragszuordnung der Buchung,
dieselbe, nach der die Budgetliste rechnet. Eine Vertragszahlung ohne Zuordnung steht
unter „Ungeplant" (oder in ihrem Budget), und der Vertrag daneben als „offen" — das ist
kein Fehler der Karte, sondern der Hinweis, dass die Zuordnung fehlt.

**Der laufende Monat nennt, womit er voraussichtlich endet** (`hochrechnung` im Kern):
offene Verträge mit ihrem Plan, gebuchte mit ihrem Ist, monatliche Budgets als
ausgegeben. Eine Zeile unter dem Ergebnis, keine dritte Spalte — je Zeile wäre die
Erwartung fast immer eine der beiden Zahlen, die schon dastehen. Ungeplantes wird nicht
dazugeschätzt; das steht im Satz darunter, weil die Zahl sonst wie eine Vorhersage läse.

**Unter der Karte steht der Weg zum Konto** („Und auf dem Konto?", die Überleitung). Er
ist aufklappbar und erscheint nur, wenn Ergebnis und Kontostandsänderung sich
unterscheiden. Er ist der Beleg, dass die Rechnung darüber gegen die Bank aufgeht, und
gehört deshalb zur Karte und nicht in einen anderen Bereich.

**Die ganze Übersicht rechnet über ALLE Konten.** Kosten hängen nicht daran, von welchem
Konto bezahlt wurde. Bis 2026-11-15 rechneten die Karten über die liquiden Konten und die
Budgetliste über alle; dasselbe Budget zeigte in Karte und Liste verschiedene Zahlen, und
der Untertitel der Seite musste es erklären. Der Satz ist weg, weil der Unterschied weg
ist.

**Die Karte „Budgets" zeigt beide Arten von Budgets** — den Rahmen dieses Monats und was
davon noch da ist. Beim Budget mit Übertrag ist der Rahmen der Übertrag aus dem Vormonat
plus der Monatsbetrag, ein Strich im Balken trennt beide; es steht unter den monatlichen
und fehlt in einem Monat vor seinem Start (`begonneneUebertragstaende`). In den Karten
oben zählt es in der Zeile „Budgets" — die Karte zeigt also, woraus diese Zeile besteht.
Liegt eine Rücklage auf einer Unterkategorie eines
Budgets, nennt dessen Zeile sie („ohne Rücklage …", `abgezogen` aus der Zuständigkeit) —
ihr Verbrauch zählt dort nicht, und sie steht nicht in derselben Karte.

**Ein anderer Monat und ein aufgeklapptes Budget werden nachgefragt** (seit 2026-12-06):
`budgetmonat` liefert die Stände eines vergangenen Monats, `budgetzeilen` die Buchungen
eines Budgets in einem Monat, `buchungLaden` die Buchung hinter einer Zeile der
Monatskarten, wenn sie im Dialog aufgehen soll. Bis dahin hiess es hier sinngemäss „ein
Wechsel soll nicht neu laden": `uebersicht` schickte die ganze Sicht mit, und der Screen
rechnete daraus jeden Monat selbst. Lokal war das billig; im Server-Betrieb ging dafür bei
jedem Öffnen der ganze Kontoauszug über die Leitung. Gerechnet wird weiter mit denselben
Funktionen (`budgetstaende`, `budgetzeilenImMonat`), nur am Ort der Daten. Solange ein
Monat geholt wird, steht in der Karte ein Satz dafür und der Wähler bleibt stehen; nach
jedem Neuladen der Übersicht fragt die Karte neu. Der Empfänger in den Monatskarten kommt
nur noch für die Buchungen mit, die sie als Posten nennen — beschränkt statt nachgeladen,
weil die Namen mit den Karten zugleich dastehen sollen. Die Vorschau („Was noch kommt“)
wechselt ihr Fenster weiter ohne Nachladen: sie ist eine kurze Liste. Geprüft in
`nachladen.test.tsx`, die Zahlen in `src/adapters/schlankeSichten.test.ts`.

**Die Depots kommen als Stand, ohne Wertreihe** (seit 2026-12-07, `depots` liefert
`Depotstand`). Die Karte zeigt Wert, Stichtag, Positionen und die Veränderung zum
vorletzten Stichtag (`seitLetztemStand`, fertig gerechnet); für Letztere kam bis dahin die
ganze Reihe jedes Depots mit. Die Entwicklung über einen Zeitraum steht in der Analyse
(`depotentwicklung`).

Darunter steht die Karte **„Was da ist"** — die realen Stände je Kontoklasse, über ALLE
Konten. Die Klasse ist die Rechenregel und jedes Konto hat genau eine, die Summen addieren
sich also zum Ganzen. Jede Bündelung, in der dasselbe Konto mehrfach vorkommen darf,
ergäbe hier „das Vermögen" grösser, als es ist — was man so ansehen will, gehört in die
Analyse.

**Sie zeigt seit 2026-11-15 auch, was GEBUNDEN ist**: unter jeder Klasse die Rücklagen
und Budgets mit Übertrag (ohne Pille für die Art), die ihr Geld dort haben,
und was frei bleibt (`bilanzJeKlasse` auf der Kontobelegung). Ein Stand ohne diese Aufteilung liest sich als verfügbar, auch
wenn er zur Hälfte einer Rücklage gehört. Die Rechnung gab es schon; zu sehen war sie
nur im Kontoauszug, je Konto. Drei Dinge daran:

- **Je Konto gerechnet, dann addiert.** Ein Überschuss auf dem einen Konto deckt die
  Lücke auf dem anderen nicht, solange niemand umbucht. Über die Summe der Klasse
  gerechnet verschwände genau die Unterdeckung, die man sehen soll.
- **Was fehlt, steht in Worten da**, nicht als negatives „frei". Es ist eine
  Einschränkung der Zahlen darüber.
- **Wo nichts gebunden ist, wird nichts aufgeteilt.** „Gebunden 0, frei alles" sagte
  nur, was die Zeile schon sagt.

**Die Karte „Da ist etwas zu tun" ist seit 2026-11-08 weg.** Sie stand ganz oben, rot
gerahmt, und meldete Konten, die im Vorschaufenster ins Minus laufen, dazu einen zu lange
zurückliegenden Abruf. Im Gebrauch war das zu laut für eine Seite, die sagen soll, wie man
dasteht. Die Rechnung dahinter (`liquiditaetsvorschau` in `core/liquiditaet.ts`)
hat **seit 2026-11-15 ihren leiseren Ort**: das Register „Ausblick" der Analyse, als
Tabelle „Reicht das Geld?" (`../analyse/LiquiditaetKarte.tsx`). Sie gehört dorthin und
nicht zurück in die Übersicht — „reicht es in den nächsten Wochen" ist eine Frage nach
vorn über einen Zeitraum, und eine Warnung, die nur erscheint, wenn etwas brennt, war
genau das, was hier zu laut war. `veraltet` am Abrufstand hat weiterhin keine Oberfläche;
dass die Vorschau nur den letzten Abruf kennt, steht dort als Satz unter der Tabelle.

**Umbuchungen zwischen erfassten Konten stehen in keiner Zeile** — sie bewegen eigenes
Geld. Zwei Ausnahmen, und beide sind Vorsorge: die Umbuchung auf ein Konto der Klasse
Vorsorge oder Investment (`istVorsorgekonto`) und die Umschichtung ohne Gegenbein, etwa
ein Wertpapierkauf auf ein Depot, das die App nicht als Konto führt. Eine Umbuchung aufs
Sparkonto zählt nicht: Geld ohne Zweck beiseitezulegen ist Überschuss.

**Mit Vorsorgeziel steht die Vorsorge mit seiner RATE da** (seit 2026-11-15), wie eine
Rücklage: in „bisher" wie in „geplant", ob überwiesen wurde oder nicht. Was tatsächlich
überwiesen wurde, steht am Posten daneben („überwiesen: …", auch wenn es nichts war —
genau das will man an dieser Zeile sehen) und im Weg zum Konto als „In die Vorsorge
überwiesen". Ohne Ziel, vor seiner ersten Annahme und ab dem Zielmonat zählt die
Überweisung selbst, wie bisher. Die Regeln stehen in `src/core/CLAUDE.md`.

**Eine Kreditrate steht geteilt da** (seit 2026-11-15), sobald eine Schuld im Bereich
Vermögen auf ihren Vertrag verweist und zwei Restschulden hat: unter „Verträge" die
Zinsen, der Posten trägt dafür das Wort „Zinsen" neben dem Namen; in der dritten Stufe
die Zeile „Tilgung" mit der Schuld als Posten. Der Status folgt dem Vertrag — ist die
Rate noch offen, ist es auch die Tilgung. Ohne eine solche Schuld gibt es die Zeile
nicht. Gerechnet wird im Kern (`tilgungAbspalten`, Regeln in `src/core/CLAUDE.md`).

**Was die Karten noch nicht können**, steht im Kopf von `core/ergebnis.ts`. Dass
Einnahmen nicht verteilt werden, ist dort eine Grenze der Kostenrechnung; für die
Übersicht ist es seit 2026-11-22 genau richtig, weil sie nach Fälligkeit zeigt. Der Kauf aus einer Rücklage wird seit Migration 76 gegen das
Angesparte geprüft; was darüber hinausgeht, steht als Kosten in der Zeile der Rücklagen.

## „Was noch kommt" zeigt Vormerkungen (seit 2026-12-05)

Eine Zahlung, die die Bank kennt und noch nicht gebucht hat, steht in der Vorschau mit dem
Wort „vorgemerkt" (Pille `neutral`, kein Warnton) in der Zeit-Reihenfolge der Liste, nicht
in einem eigenen Block. Zugerechnet wird in `core/vertraege/offeneFaelligkeiten.ts`
(`vorschauAlleKonten`), die Übersicht rechnet nichts dazu: eine Rate mit Vormerkung bleibt
EINE Zeile, mit Tag und Betrag der Bank; eine Vormerkung ohne Vertrag ist eine eigene Zeile.

**Die Summe zählt sie mit, und das ist Absicht:** die Stände dieser Seite kommen aus den
Buchungen und enthalten Vormerkungen nicht, die Zahlung geht also noch ab. Wer sie aus der
Liste nähme, ließe das Geld im Stand stehen und aus der Vorschau verschwinden. Die
Liquiditätsvorschau der Analyse rechnet umgekehrt (ihr Startwert enthält sie schon).
