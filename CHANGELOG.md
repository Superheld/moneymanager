# Changelog

Alle nennenswerten Änderungen an Moneymanager. Format angelehnt an
[Keep a Changelog](https://keepachangelog.com/de/1.0.0/); Versionierung [SemVer](https://semver.org/lang/de/).

## [0.50.0-pre.2] — 2026-12-24

Dieselbe App wie 0.50.0-pre.1, diesmal für macOS, Windows und Linux: die erste gab es nur für
Linux, weil der Bau der beiden anderen nicht durchlief.

## [0.50.0-pre.1] — 2026-12-24

Eine neue Oberfläche für Handy, Tablet und Rechner, vom Handy her gebaut. Die bisherige ist
weg, und mit ihr einige Auswertungen (unten). An den Daten ändert der Wechsel nichts. Sechs
Migrationen (97 bis 102): neue Spalten für Budgets, Verträge und Rücklagen und ein Index, der
Bestand bleibt, wie er ist.

**Neu:** **Eine Oberfläche für alle Geräte.** Am Handy steht die Navigation unten und eine
Sache öffnet sich als Blatt von unten; am Tablet und am Rechner stehen zwei Seiten
nebeneinander, und das Blatt daneben. Die Bereiche: Übersicht, Verträge, Budgets, Rücklagen,
Vorsorge, Zu erledigen, Konten, Vermögen, Analyse, Einstellungen.

**Neu:** **Zu erledigen** sammelt, was eine Antwort braucht: Buchungen zum Ansehen, vielleicht
Doppelte, und die Zeilen einer eingelesenen Datei.

**Neu:** Verträge, Budgets und Rücklagen haben eine eigene Seite **„Alle“**, und ein geöffnetes Blatt
schliesst oben mit einem X.

**Neu:** Je Konto steht, **was wirklich frei ist**: der Stand ohne das Zurückgelegte, ohne
offene Verträge und ohne offene Budgets bis zum Monatsende.

**Neu:** **Rücklagen über ein ganzes Jahr:** was am Ende jedes Monats zurückgelegt war und nach Plan
sein wird; antippen zeigt je Rücklage, was dazukam und wofür sie gebraucht wurde. Alle Rücklagen
stehen auf einer eigenen Seite.

**Neu:** **Budgets über das ganze Jahr**, Monat für Monat, bis Ende des nächsten Jahres, getrennt in
„Sammelt sich an“ und „Jeden Monat neu“. Dazu steht, wie viel dafür auf jedem Konto sein muss, und
eine Seite zeigt alle Budgets.

**Neu:** Ein **Budget** darf in der Vergangenheit beginnen und schon **Angespartes mitbringen**, und
seine Art lässt sich ab einem Monat wechseln. Was davor war, bleibt.

**Neu:** Das **Ziel einer Rücklage** und ihr Endmonat lassen sich ab einem Monat ändern, ohne die
Monate davor umzurechnen.

**Behoben:** Wechselt der **Turnus eines Vertrags**, zählt der neue ab dem gewählten Tag. Bisher
Gezahltes bleibt richtig stehen.

**Geändert:** **Buchungen, die von der Bank kamen, lassen sich nicht mehr löschen**, und ein
Konto mit solchen Buchungen lässt sich nur stilllegen. Was du von Hand eingetragen hast,
bleibt löschbar; was aus einer Datei kam, geht zurück zu den eingelesenen Zeilen.
Tag und Betrag solcher Buchungen stehen fest, auch wenn das Konto keinen Bankzugang mehr hat, und
eine eingelesene Zeile, die auch die Bank gemeldet hat, lässt sich nicht weglegen.

**Geändert:** **Was die Bank meldet, wird immer gebucht.** Lag dieselbe Zahlung schon aus einer Datei
da und wartete, bucht der Abruf sie jetzt mit, einmal. Vorher fehlte sie im Kontostand, bis du sie
bestätigt hattest.

**Behoben:** Eine getrennte Umbuchung, die danach eine Kategorie bekommt oder aufgeteilt wird,
**zählt jetzt als Ausgabe oder Einnahme**. Vorher blieb sie in den Budgets unsichtbar.

**Entfernt:** Der **Bericht**, die **Planrechnung**, die **Auffälligkeiten**, die **Reichweite**
(„Wie lange reicht es ohne Einnahmen?“) und der **Ausblick über zwölf Monate** der Analyse.
Geblieben sind Ausgaben, Verlauf und die nächsten Wochen.

**Entfernt:** **Mehrere Buchungen auf einmal bearbeiten** oder löschen. Abhaken geht weiter für
alle gezeigten zugleich, und eine Kategorie für alle Zeilen, die eine Suche in einer
eingelesenen Datei findet.

**Geändert:** Server und Geräte müssen **zusammen aktualisiert** werden: eine ältere App meldet am
neuen Server „App zu alt“.

## [0.31.0-pre.8] — 2026-12-06

Der Server: die App kann statt mit dem Bestand auf diesem Rechner mit einem auf einem
eigenen Server arbeiten — etwa einem Raspberry Pi im eigenen Tailnet —, und das Handy öffnet
denselben Bestand im Browser. Wer keinen Server betreibt, merkt davon nichts: die App läuft
allein wie bisher. Fünf Migrationen (92 bis 96): sie legen die Tabellen des Servers an
(Geräte, Passkeys, Geheimnisse, Zeitplan) und am Bankzugang den Schalter für den täglichen
Abruf. Die Desktop-App benutzt sie nicht, am Bestand ändert sich nichts.

**Neu:** Unter Einstellungen die Karte **„Server“**: Adresse eintragen, das Gerät am Server
freigeben lassen und umschalten. Im Server-Betrieb gehen alle Aufrufe an den Server, nie
still zurück an den Bestand auf diesem Rechner; ist er nicht erreichbar, sagt die App es
und lässt dich wählen. Erlaubt sind nur Adressen im eigenen Tailnet (`*.ts.net`) und lokale.

**Neu:** **Das Handy als Fenster:** der Server liefert die Oberfläche selbst aus. Ein Gerät
meldet sich mit einem Code an, den der Betreiber am Server freigibt, und entsperrt die App
bei jedem Start mit **Face ID** (Passkey). Nach einigen Minuten im Hintergrund ist sie
wieder gesperrt.

**Neu:** **„Server verwalten“** für Geräte mit dem Recht dazu: Geräte freigeben und
widerrufen, Agenten anlegen, Produktnummer und PIN für den Abruf hinterlegen. Was Zugang
vergibt oder ein Geheimnis setzt, verlangt zusätzlich das Server-Passwort. PIN und
Produktnummer gehen nur hinein, nie zurück, und stehen in keinem Export.

**Neu:** **Bankabruf auf dem Server:** abrufen und einen Zugang prüfen laufen dort, die
Rückfragen der Bank (Freigabe in der Banking-App oder TAN abtippen) beantwortest du am
Gerät. Nur an Bankadressen der DK-Liste. Auf dem Server-Rechner kommt der Container nur
über einen Vermittler hinaus, der allein diese Adressen durchlässt; sonst erreicht er nichts,
auch keinen Namensdienst (Einrichtung: `server/haertung/einrichten.sh`, Prüfung:
`moneymanager-vermittler-pruefen`).

**Neu:** **Täglicher Abruf:** je Bankzugang wählbar, beim Einrichten gefragt, ab Werk aus.
Verlangt die Bank dafür eine Freigabe, steht in der Übersicht **„Freigabe nötig“** mit
„Jetzt abrufen“. Uhrzeit und Schalter in „Server verwalten“.

**Neu:** **Exporte im Server-Betrieb** über die Verwaltung, nur mit Verwaltungsrecht und
Server-Passwort; auf dem Handy als Download.

**Neu:** Ein **Agent** kann den Bestand über einen eigenen Eingang lesen (MCP), nur auf dem
Server-Rechner selbst erreichbar und nur lesend.

**Geändert:** Fürs **Handy** zugeschnitten: Verträge, Budget-Vorschläge und das
Verlaufsdiagramm (antippbar, Monat wählbar); beim Öffnen eines Dialogs springt keine
Tastatur mehr auf, Buchungszeile und Kategorie-Pille sind gross genug für den Finger.

## [0.31.0-pre.7] — 2026-12-05

Erstattungen in den Budgets, und die Vorschau kennt, was die Bank vorgemerkt hat. Eine
Migration (91): die Vormerkung bekommt zwei Spalten, am Bestand ändert sich nichts.

**Neu:** Eine **Erstattung** zählt im Budget in dem Monat, in dem sie eingeht, und steht
im Balken als grünes Stück: im Budgetposten, in der Liste, im Verlauf und in der
Übersicht, jeweils mit „zurück" und dem Betrag. Der verbrauchte Betrag daneben bleibt
netto. Eine Rücksendung zählt, sobald sie eine Ausgaben-Kategorie trägt; kennt die App den
Händler aus früheren Käufen, schlägt sie dessen Kategorie vor.

**Neu:** **„Was noch kommt"** in der Übersicht zeigt, was die Bank schon vorgemerkt hat:
eine Rate trägt dann das Wort „vorgemerkt" mit Tag und Betrag der Bank, eine Vormerkung
ohne Vertrag steht als eigene Zeile. Beides zählt weiter zu dem, was noch abgeht.

**Neu:** Eine alte Rücklage ohne Kategorie lässt sich im Dialog **als Sparziel führen**.
Sie wird danach abgeschlossen statt ausgebucht; Stand und frühere Ausbuchungen bleiben.
Umgestellt wird nur auf Wunsch, und zurückstellen lässt es sich nicht.

**Geändert:** Eine Rücklage **ohne Rate im Monat** steht in der Übersicht trotzdem, ohne
Betrag; ist ihr Ziel erreicht, steht es daneben.

**Geändert:** Liegt auf einer Kategorie eine Rücklage, nennt die Liste im Bereich
**Budgets** sie beim Namen und führt mit einem Klick dorthin, statt nur „kein Budget" zu
sagen.

**Geändert:** Der **Tacho der Rücklagen** zählt Geld nicht mehr mit, das auf einem
Rücklagenkonto für Budgets gebunden ist; der Betrag steht weiter daneben.

**Geändert:** Eine **überfällige Rate**, die noch nicht gebucht ist, bleibt in „Reicht das
Geld?" und in der Vorschau stehen, auf heute und als überfällig benannt.

**Behoben:** „Reicht das Geld?" zog eine Rate doppelt ab, wenn sie schon gebucht oder von
der Bank vorgemerkt war. Das gilt jetzt auch für Lastschriften, die über die
Gläubiger-ID erkannt werden, und für Umbuchungen zwischen eigenen Konten.

## [0.31.0-pre.6] — 2026-12-01

Rückmeldungen aus dem Test der Vorabversion 5: Bedienung mit der Tastatur, die
Planrechnung ohne Glättung, und Budgets und Rücklagen sagen, was sie sich auf einem Konto
teilen. Keine Migration.

**Neu:** Im Bereich Budgets zeigt die Karte **„Wo das Geld der Budgets liegt"** je Konto,
was dort für Budgets mit Übertrag gebunden und gedeckt ist — mit den Rücklagen auf
demselben Konto, dieselben Zahlen wie „Gebunden auf …" im Kontoauszug. Budgets ohne Konto
stehen darunter benannt.

**Geändert:** Teilen sich Rücklagen und Budgets ein Konto, steht es dabei: an jeder Zeile
der Belegung, ob sie eine Rücklage oder ein Budget ist, und darunter, wie viel für beide
gebunden ist. Im Bereich Rücklagen nennen die Kennzahlen und der Tacho, was davon für
Budgets gebunden ist. Liegt ein Budget auf einem Konto für den Alltag, sagt ein Satz, dass
„gedeckt" und „frei" dort nur für den Kontostand von heute gelten. An der Rechnung der
Deckung ändert sich nichts.

**Geändert:** Die **Planrechnung** zeigt Verträge in dem Monat, in dem sie fällig werden,
mit dem ganzen Betrag — ein Quartalsvertrag steht in jedem dritten Monat und dazwischen
nicht. Bisher war er auf alle Monate verteilt, und zwölf gleich grosse Monate verbargen,
in welchem es eng wird. Die Summe ist damit, was im Fenster fällig wird.

**Geändert:** Die Liste im Bereich **Budgets** zeigt je Kategorie nur noch, was gegen ein
Budget zählt: Ausgaben ohne Vertragszahlungen und ohne das, was eine Rücklage trägt. Die
Angabe „davon Vertrag", die Rücklagen in der Liste und ihr Filter sind weg, ebenso in den
Vorschlägen. Wie ein Budget rechnet, ist unverändert.

**Geändert:** **Beendete Verträge** stehen in einer eigenen Karte unter den laufenden,
zuletzt beendet zuerst; die Kennzahl „Verträge" zählt nur noch laufende.

**Geändert:** Ein Dialog **speichert mit Enter** aus jedem Eingabefeld, und beim Öffnen
steht der Zeiger in einem Feld, wenn es eines gibt (bei vorbelegtem Datum im Betrag).

**Geändert:** Die Karte „Damit die Zahlen stimmen" der Übersicht kommt nach einem Abruf
nicht wieder: der Schritt „Wofür war das Geld?" ist erledigt, sobald eine Zahlung eine
Kategorie trägt.

**Behoben:** Eine Kategorie direkt in der Buchungsliste zu wählen, öffnete nebenbei den
ganzen Buchungsdialog. Dasselbe konnte in aufgeklappten Buchungslisten passieren.

**Behoben:** Im Bereich Budgets wurden beim Überfahren der Liste zeitweise mehrere
Hauptkategorien zugleich hervorgehoben. Die Hervorhebung ist weg; was zusammengehört,
zeigt die Schiene links.

## [0.31.0-pre.5] — 2026-12-01

Budgets und Rücklagen sind getrennt: Das Budget für Unregelmäßiges ist wieder ein Budget,
mit Übertrag in den nächsten Monat, und eine Rücklage ist nur noch, was abgeschlossen
wird — ein Wertverlust oder ein Sparziel, mit oder ohne Kategorie. **Migrationen 87 bis
90**; Migration 90 baut den Bestand um: Rücklagen, die weiterliefen, werden Budgets mit
Übertrag. Die Sicherung vor den Migrationen ist der Weg zurück.

**Neu:** Budgets für Unregelmäßiges stehen wieder im Bereich Budgets, als **Budget mit
Übertrag**: ein Betrag im Monat, dessen Rest nicht verfällt, sondern in den nächsten Monat
mitgeht (Reparaturen). Beim Anlegen wählst du „monatlich" oder „mit Übertrag". In der
Liste trägt es einen Punkt mit Ring und die Marke „mit Übertrag"; der Balken zeigt, was
diesen Monat zur Verfügung steht, und ein Strich trennt den Übertrag vom Betrag dieses
Monats. Ein eigener Filter zeigt nur diese Budgets, ein Klick auf die Zeile den Verlauf.

**Geändert:** Was bisher als Rücklage „läuft weiter" geführt wurde, ist jetzt ein Budget
mit Übertrag — mit demselben Stand, demselben Namen, demselben Konto und allen bisherigen
Beträgen. Beim ersten Start nach dem Update zieht es von selbst um. Fünf Dinge sehen
danach anders aus:

- In den Monatskarten, im Bericht und in der Planrechnung steht es in der Zeile
  „Budgets" statt in der Zeile „Rücklagen" — auch in vergangenen Monaten. Was ein Monat
  insgesamt kostet und was am Ende bleibt, ist dasselbe; die Zwischensumme „nach dem
  Alltag" ist um seinen Betrag kleiner, und die Sparquote zählt ihn nicht mehr mit.
- Der Bereich Rücklagen zeigt nur noch Sparziele und Wertverluste, und seine Kennzahlen
  (Soll, Deckung, Bedarf) zählen nur noch sie. „Wo das Geld liegt" nennt ein Budget mit
  Übertrag weiter, wenn es sich ein Konto mit einer Rücklage teilt.
- Hängen ein Budget mit Übertrag und eine Rücklage an derselben Kategorie, trägt das
  Budget die Ausgaben dort; eine Buchung wartet dann nicht mehr auf eine Zuordnung. Was
  du einer Rücklage ausdrücklich zugeordnet hast, bleibt bei ihr.
- Im Kontoauszug heißt eine solche Ausgabe „aus Budget …" statt „aus Rücklage …".
- Die Karte „Budgets" der Übersicht zeigt es mit, unter den monatlichen: was diesen
  Monat noch da ist, gegen Übertrag plus Monatsbetrag.

Eine Rücklage „läuft weiter" mit Ziel und Frist, eine zweite an derselben Kategorie und
eine an der Kategorie eines Budgets können kein Budget werden. Sie bleiben Rücklagen und
lassen sich jetzt abschließen.

**Neu:** Eine Rücklage braucht keine Kategorie mehr. Mit Kategorie trägt sie wie bisher,
was dort und in den Unterkategorien landet (der Urlaub mit eigener Kategorie). Ohne
Kategorie trägt sie genau die Buchungen, die du ihr im Buchungsdialog unter „Aus einer
Rücklage bezahlt?" zuordnest — eine oder mehrere, aus jeder Kategorie (die Kamera). Eine
gesetzte Kategorie lässt sich im Dialog der Rücklage wieder lösen. Abgeschlossen wird
beides gleich.

**Geändert:** Die Vorschläge für Unregelmäßiges stehen im Bereich Budgets, in einer
eigenen Karte, und legen ein Budget mit Übertrag an.

**Behoben:** Eine Rücklage mit Ziel zeigt nach Ablauf ihrer Frist keine Rate mehr. Liste
und „Bedarf" nannten sie weiter, obwohl der Monat längst nichts mehr dafür kostete. Das
gilt auch für einen Wertverlust, dessen Sache ihre Haltbarkeit erreicht hat. Eine Rücklage
ohne Ziel läuft weiter wie bisher.

**Neu:** Welche Konten deine Rücklagenkonten und welche deine Vorsorgekonten sind, wählst
du jetzt im Bereich selbst: der Knopf „Rücklagenkonten" im Bereich Rücklagen, der Knopf
„Vorsorgekonten" an der Vorsorge im Bereich Vermögen. Der Dialog setzt dasselbe Feld wie
„Wofür" in der Kontenverwaltung — ein Konto gehört weiter zu genau einem Bereich, und an
jeder Zeile steht, wozu es bisher gehört und wozu danach.

**Geändert:** Der Bereich Budgets zeigt alle Ausgabenkategorien statt nur der Budgets, und
an jeder steht, wer sie trägt: ein Budget, eine Rücklage oder niemand. Eine Linie am Rand
zeigt, wie weit ein Budget reicht — und wo es eine Lücke hat, weil darunter ein eigenes
Budget oder eine Rücklage hängt. Fährst du über eine Zeile, bleibt stehen, was derselbe
trägt. Ein Filter zeigt nur die Kategorien mit Budget, mit Rücklage oder ohne beides; an
einer Kategorie ohne Budget legt ein Plus eines an. Vertragsraten stehen als „davon
Vertrag" an der Zeile, weil kein Budget sie zählt.

**Geändert:** Der Bereich Rücklagen steht in Reitern. Im ersten stehen die Rücklagen
selbst, in zwei Gruppen nebeneinander und je in einer kurzen Zeile: **Wertverluste** (mit
Kaufpreis und Nutzungsdauer; ein Balken gegen den Kaufpreis mit einem Strich für den
Wertverlust bis heute) und **Sparraten** (alle anderen; der Stand der letzten zwölf Monate
als Linie). Welche Gruppe, bestimmt die gewählte Art. „Wartet auf Zuordnung", „Geld und Konten" (Diesen Monat, Wo das Geld liegt,
Faustformel), „Schon abgeschlossen" und die Vorschläge haben je einen eigenen Reiter. Die
Kennzahl „Ziele gesamt" ist weggefallen, der Erklärtext steht hinter seiner Frage.

**Neu:** Bei einem Wertverlust steht, was ein Verkauf der Sache bringen müsste, damit er
zusammen mit dem Zurückgelegten wieder den Kaufpreis ergibt.

**Neu:** Die Art einer Rücklage wählst du selbst — „Wertverlust" oder „Sparrate" ist die
erste Frage beim Anlegen und Bearbeiten, und die Felder darunter folgen ihr. Die Art lässt
sich später ändern. **Migration 87** legt dafür eine Spalte an: jede bestehende Rücklage
wird eine Sparrate, ausser denen, an denen Kauf und Nutzungsdauer schon eingetragen sind.

**Neu:** Ein Wertverlust rechnet vom Wert zurück. Du gibst drei Dinge an — was die Sache
wert war, an welchem Tag, und wie lange sie ab da hält (am Kauftag ist der Wert der
Kaufpreis; wer den Kauftag nicht mehr weiss, nimmt den Wert von heute). Die Rücklage
beginnt dann mit dem, was die Sache bis dahin schon verloren hat, und legt ab jetzt ihren
Wertverlust je Monat zurück; Ziel, Frist und Beginn fragt der Dialog dafür nicht mehr.
Kein vergangener Monat ändert sich dadurch. **Migration 88** legt zwei leere Spalten an.
Ein Wertverlust von vor diesem Update rechnet weiter wie bisher, bis du ihn einmal
speicherst.

**Geändert:** Ein Wertverlust braucht keine Kategorie mehr; das Feld steht bei ihm nicht
mehr im Dialog. Hängt ein bestehender noch an einer, bleibt sie, bis du sie dort
ausdrücklich löst — danach trägt er keine Ausgaben dieser Kategorie mehr, auch die
früheren fallen zurück in ihre Monate. Eine Sparrate braucht ihre Kategorie weiterhin.

**Neu:** Im Dialog eines Wertverlusts lässt sich die Buchung des Kaufs suchen (nach Name,
Betrag oder Datum). Sie füllt Wert und Tag, und sie gehört danach dem Wertverlust: kein
Budget zählt sie, und ihr Monat kostet sie nicht mehr — die Sache kostet über die Raten.
Liegt die Buchung in einem vergangenen Monat, ändert sich dieser Monat. Wird die Rücklage
abgeschlossen, bleibt der Kauf, was er war. **Migration 89** legt zwei leere Spalten an.

## [0.31.0-pre.4] — 2026-11-26

Umbuchungsverträge erkennen ihre Umbuchungen genauer, und der Bereich Rücklagen zeigt,
welche Verträge hinter dem Plan stehen. Keine Migration.

**Neu:** Die Karte „Diesen Monat" im Bereich Rücklagen nennt unter den drei Zahlen die
Verträge hinter „eingerichtet" — je Vertrag der Weg von Konto zu Konto und die Rate je
Monat. Bisher stand dort nur die Summe.

**Geändert:** Ein Umbuchungsvertrag (etwa die Sparrate vom Giro aufs Tagesgeld) nimmt eine
Umbuchung nur noch von selbst, wenn Weg, Betrag und Termin passen. Bisher genügte der Weg,
und jede einzelne Umbuchung zwischen denselben zwei Konten landete beim Vertrag. Nach dem
Update verliert ein solcher Vertrag deshalb Zuordnungen, die nur am Weg hingen; was du von
Hand zugeordnet hast, bleibt.

**Neu:** Was auf dem Weg eines Umbuchungsvertrags liegt und nur ungefähr passt, steht am
Vertrag unter „Könnte dazugehören". Und im Buchungsdialog lässt sich eine Umbuchung von
Hand einem Vertrag zuordnen oder ausdrücklich keinem.

**Behoben:** Der „Plan" im Bereich Rücklagen zählte die Umbuchung eines Vertrags weiter
mit, nachdem der Vertrag beendet war. Ein gekündigter Vertrag zählt jetzt bis zu seinem
Ende, danach nicht mehr.

## [0.31.0-pre.3] — 2026-11-24

Ein Vertrag lässt sich kündigen, statt ihn löschen zu müssen, und trägt seine Zahlung
jetzt selbst. Ein Zurück zu pre.2 gibt es nur über die Tagessicherung vor den Migrationen.

**Drei Migrationen** (84–86). 84: die Zahlung eines Vertrags (Betrag, Rhythmus, erste
Fälligkeit, Konto) zieht aus einer eigenen Tabelle in den Vertrag selbst; jede geplante
Zahlung wird überführt, die alte Tabelle fällt erst, wenn sie leer ist. 85 und 86: der
Vertrag bekommt ein Ende als Datum, der gespeicherte Status fällt weg.

### Neu

**Einen Vertrag kündigen.** Im Dialog steht unter den Vertragsdaten „Gekündigt zum". Bis
zu diesem Tag wird weiter geplant und der Vertrag kostet weiter, danach nicht mehr — in
der Übersicht, in der Planrechnung und bei „Reicht das Geld?". Der Vertrag bleibt in der
Liste stehen, als gekündigt mit Datum und später als beendet; die Zuordnungen seiner
Zahlungen bleiben, und sein Vorschlag kommt nicht wieder. Wer das Feld leert, nimmt die
Kündigung zurück.

### Geändert

**Jede geplante Zahlung ist ein Vertrag.** Eine geplante Zahlung, die an keinem Vertrag
hing (möglich nur aus einer früheren Fassung der Planung), stand im Ausblick, liess sich
aber nirgends bearbeiten. Sie erscheint jetzt als Dauervertrag unter Verträge und kann
dort geändert oder gelöscht werden. Geplante Zahlungen heissen überall wie ihr Vertrag.

## [0.31.0-pre.2] — 2026-11-24

Die Übersicht zeigt Verträge jetzt im Monat, in dem sie fällig sind; die anteilige Rechnung
steht als Planrechnung in der Analyse. Depots zählen einzeln zum Vorsorgeziel, eine Rücklage
kann eine Ausgabe auch ausserhalb ihrer Kategorie tragen, und „Reicht das Geld?" zeigt eine
Kurve. **Zwei Migrationen** (82, 83): 82 legt drei leere Spalten an der Rücklage an, 83 gibt
dem Depot ein Vorsorgeziel und ein Verrechnungskonto und ordnet jedes vorhandene Depot dem
Vorsorgeziel zu — so, wie es bisher schon gezählt wurde. Ein Zurück zu pre.1 gibt es nur
über die Tagessicherung vor den Migrationen.

### Neu

**Die Planrechnung**, als neues Register in der Analyse: der Plan der Ergebnisrechnung für
zwölf Monate ab dem laufenden, Verträge anteilig — oben die Summe mit ihren Stufen, darunter
Monat für Monat. Ungeplantes ist nicht eingerechnet und steht offen unter der Summe. Ohne
Plan gibt es den Reiter nicht.

**Depots im Bereich Vermögen.** Eine eigene Karte zeigt je Depot Depotwert, Stichtag und
Verrechnungskonto mit Stand, dazu die Summe. Je Depot wählst du, ob es zum Vorsorgeziel
zählt und welches Konto sein Verrechnungskonto ist. Zählt das gewählte Konto über seine
Klasse nicht mit, sagt der Dialog das und wie es dorthin kommt. Ein neu abgerufenes Depot
zählt zum Ziel.

**Eine Rücklage kann eine Ausgabe auch ausserhalb ihrer Kategorie tragen.** Im
Buchungsdialog steht dafür die Gruppe „Andere Rücklagen": jede laufende Rücklage, die
abgeschlossen wird und schon begonnen hat. So belastet der Kauf eines Fernsehers die
Rücklage „Fernseher", auch wenn er unter einer Kategorie mit Budget gebucht ist, und
erscheint im Budget nicht mehr. Das geht nur bei Ausgaben ohne Vertrag, nicht bei
Umbuchungen. Ist an der Kategorie sonst nichts zu entscheiden, steht die Wahl hinter „Aus
einer Rücklage bezahlt?".

**Wertverlust neben dem Stand.** Eine Rücklage, die einen Gegenstand ersetzen soll, kann
Kaufdatum, Kaufpreis und Nutzungsdauer tragen (im Dialog unter „Wertverlust zeigen"). Dann
steht neben dem Stand, was der Gegenstand bis heute an Wert verloren hat und was der Stand
davon nicht deckt, und im Verlauf eine zweite, gestrichelte Linie ab dem Kauf. An keiner
Rechnung ändert das etwas.

**„Reicht das Geld?" als Kurve.** Über der Tabelle steht der Stand aller Konten der Tabelle
Tag für Tag, fest und erwartet. Beim Darüberfahren, Antippen oder mit den Pfeiltasten
stehen darunter Tag, beide Stände, die Posten des Tages und der Budgetanteil. Eine
Umbuchung zwischen zwei dieser Konten bewegt die Kurve nicht.

### Geändert

**Die Übersicht zeigt Verträge im Monat ihrer Fälligkeit**, mit dem ganzen Betrag: ein
Vertrag über 90 je Quartal steht in einem Monat mit 90 und in den beiden anderen gar nicht,
statt mit 30 in jedem. Die übrigen Zeilen rechnen wie bisher; Kostensicht, Bericht und
Reichweite bleiben anteilig.

**Die Vorsorge zählt nur die Depots, die dem Ziel zugeordnet sind** — bisher zählte jedes.
Die Migration ordnet jedes vorhandene Depot dem Ziel zu, an der Summe ändert sich also
zunächst nichts. Unter „Heute dafür da" stehen die Posten jetzt einzeln: Depots mit ihrem
Verrechnungskonto darunter, weitere Konten der Klassen Vorsorge und Investment,
Vermögenswerte mit Haken.

**„Ohne Budget und ohne Vertrag" heisst in der Analyse „Ungeplant"** und zählt dieselbe
Menge wie die Zeile „Ungeplant" der Monatskarten: Rücklagen ausgenommen, Wartendes
mitgezählt und als Pille ausgewiesen. Je Kategorie stehen Summe und Anzahl da, ein Klick
zeigt die Buchungen.

**Am Handy steht die Arbeit oben.** Unter Buchungen kommt zuerst der Kopf des Auszugs mit
einem Auswahlfeld für das Konto und den Knöpfen samt „Abrufen", dann das Gebuchte; die
Kontenliste steht eingeklappt darunter. Unter Rücklagen steht „Wartet auf Zuordnung" ganz
oben, dann je Rücklage eine kurze Zeile mit Stand und Balken, die sich aufklappen lässt;
Stand, „Wo das Geld liegt", die Vorschläge und das Abgeschlossene stehen eingeklappt
darunter.

### Behoben

**Am Handy, was in pre.1 noch offen war:** Vermögen, Analyse und die Kategorien in den
Einstellungen passen in den Bildschirm, und das Suchfeld der Inbox zoomt beim Antippen
nicht mehr. Reiterleisten, die nicht in eine Zeile passen, zeigen an der Kante, dass es
weitergeht, und rücken den gewählten Reiter ins Bild. Aufklappende Zeilen sind gross genug
für den Finger, und in der zweiten Tabellenzeile steht kein Trenner mehr allein am
Zeilenende.

**SQLite ist auf 3.54.1 gehoben, SQLCipher auf 4.20.0** (libsqlite3-sys 0.40.0, sqlx 0.9.1).
Damit ist RUSTSEC-2026-0459 behoben: eine untergeschobene `-wal`-Datei mit fremder
Seitengrösse konnte Speicher des Prozesses in Abfragen zurückgeben. Das Dateiformat bleibt
dasselbe — ein mit der bisherigen Fassung verschlüsselter Bestand geht unverändert auf,
geprüft an einer mit ihr geschriebenen Datei samt WAL.

**Abhängigkeiten gehoben:** Tauri 2.12 mit dem Updater 2.14.1 — damit zip 9 statt zip 4,
und die Freigaben für dessen Meldungen fallen weg —, argon2 0.6 und chacha20poly1305 0.11
für die Verschlüsselung, url 2.5.9 (RUSTSEC-2026-0592), dazu neun kleine Hebungen auf
beiden Seiten. Dass ein mit der alten Fassung geschriebener Schlüssel weiter aufgeht,
prüfen jetzt feste Testvektoren aus dieser Fassung.

## [0.31.0-pre.1] — 2026-11-22

Die Übersicht rechnet jetzt, was ein Monat kostet, statt nur, was vom Konto geht; Rücklagen
und aufbauende Budgets sind eine Sache geworden; neu sind der Bereich Vermögen, der Bericht
und die Frage „Reicht das Geld?". Am Handy gibt es eine Leiste unten. **Sechs Migrationen**
(76–81): sie legen die Tabellen für Vermögen und Vorsorgeziel an und bauen die Rücklagen um —
jedes aufbauende Budget wird eine Rücklage, die weiterläuft. Vergangene Monate rechnen wie
vorher. Ein Zurück zu 0.30.0 gibt es nur über die Tagessicherung vor den Migrationen.

### Neu

**Der Bereich Vermögen.** Vermögenswerte (etwa ein Fahrzeug oder eine Versicherung mit
Rückkaufswert) und Schulden stehen mit Wert bzw. Restschuld zum Stichtag da, wie man sie aus
dem Auszug abliest. Daraus und aus Konten und Depots rechnet die App das Nettovermögen, mit
seinem Verlauf über die Monatsenden.

**Das Vorsorgeziel**, im Bereich Vermögen. Aus dem, was du im Monat brauchst, der erwarteten
Rente, der Dauer und der Rendite rechnet es, was am Zieltag da sein muss und welche Sparrate
das im Monat verlangt. Geänderte Annahmen gelten ab dem Monat, in dem du sie einträgst.

**Der Bericht**, als neues Register in der Analyse. Für einen abgeschlossenen Monat oder ein
Kalenderjahr steht auf einem Blatt: was der Zeitraum gekostet hat und was bleibt, neben dem
Vormonat bzw. Vorjahr; der Weg zur Änderung der Kontostände; und das Nettovermögen am Anfang
und am Ende. Wählbar ist nur, was ganz erfasst ist.

**„Was hat der Monat gekostet?"** im Verlauf der Analyse, neben „Wofür ging Geld raus?". Je
Monat dieselbe Rechnung wie in den Monatskarten, als Diagramm oder Tabelle, mit dem Anteil
der Verträge und der Sparquote. Der laufende Monat steht da, zählt aber in keine Kennzahl.

**„Reicht das Geld?"** im Register Ausblick: je liquidem Konto Tag für Tag vorgerechnet — Stand
heute, der tiefste Stand fest und erwartet, und ab wann es ins Minus geht. Darunter **„Wie
lange reicht es ohne Einnahmen?"**: das freie Geld der liquiden Konten gegen die Kosten eines
Monats, einmal ohne und einmal mit dem Zurücklegen. Ein überzogenes Konto zählt mit seinem
Minus.

**„Voraussichtlich am Monatsende"** in der Karte des laufenden Monats: offene Verträge mit
ihrem Betrag, monatliche Budgets als ausgegeben gerechnet.

**Einordnung in den Buchungen.** Jede Zeile sagt in einer eigenen Spalte, wie die Buchung
zählt — Einnahme, Vertrag, monatliches Budget, aus Rücklage, Vorsorge, Umbuchung, Ungeplant.
Der Buchungsdialog sagt dasselbe als Satz mit dem Grund.

**„Damit die Zahlen stimmen"**, als Karte in der Übersicht: was die App noch wissen muss
(Konten, Buchungen, Kategorien, Verträge, Budgets, Rücklagen), mit dem Weg in den Bereich
dafür. Ist alles erledigt, verschwindet sie. Jeder Bereich sagt ausserdem, wenn er noch
leer ist, was hierher gehört und was als Nächstes dran ist; nach dem Import steht der
nächste offene Schritt.

**Wo das Geld liegt**, als Karte im Bereich Rücklagen: je Konto, welche Rücklagen dort ihr
Geld haben, was davon gedeckt ist und was frei bleibt — und wenn der Stand nicht reicht, was
fehlt. Am Ende die Rücklagen ohne Konto; ein Klick öffnet sie zum Eintragen. Gebunden und
frei steht ausserdem in der Übersicht unter „Was da ist", je Kontoklasse.

**Wartet auf Zuordnung**, als Karte im Bereich Rücklagen. Hängen mehrere Rücklagen an
derselben Kategorie, stehen dort die Buchungen, bei denen noch offen ist, welche sie trägt;
gewählt wird direkt in der Zeile, auch „keine Rücklage". Dasselbe geht im Buchungsdialog.

**„Könnte dazugehören"** an einem Vertrag: Buchungen ohne Vertrag, die nach Kategorie, Betrag
und Termin passen. Zugeordnet wird nur auf deinen Klick.

**Eine Kreditrate steht als Zinsen und Tilgung da.** Verweist eine Schuld auf den Vertrag,
über den ihre Rate läuft, stehen unter „Verträge" nur die Zinsen und die Tilgung in einer
eigenen Zeile, denn sie baut Vermögen auf. Abgeleitet wird sie aus den eingetragenen
Restschulden. Was am Ende frei bleibt, ändert sich dadurch nicht.

### Geändert

**Die Monatskarten zeigen, was der Monat kostet.** Einnahmen, Verträge, monatliche Budgets
und Ungeplantes, dann Rücklagen, Vorsorge und Anlage, in drei Stufen bis „Bleibt wirklich
frei". Ein Vertrag kostet jeden Monat seinen Anteil, auch wenn er jährlich abgebucht wird;
eine Rücklage kostet ihre Rate. Ein Kauf aus einer Rücklage zählt damit nicht mehr doppelt;
nur was über das Angesparte hinausgeht, kostet seinen Monat. Aufklappbar darunter „Und auf
dem Konto?": warum das nicht dasselbe ist wie die Änderung der Kontostände. Als Vertrag
zählt, was einem Vertrag zugeordnet ist.

**Aufbauende Budgets sind jetzt Rücklagen.** Der Bereich Rücklagen zeigt alle in einer
Liste, mit Kategorie, Rate, Stand (auch im Minus), bei einem Ziel dem Fortschritt und dem
Konto; ein Klick auf den Namen zeigt den Verlauf. Jede Rücklage **läuft weiter** oder **wird
abgeschlossen** — das wählst du beim Anlegen. Unter Budgets stehen nur noch die monatlichen;
liegt eine Rücklage auf einer Unterkategorie, sagt das Budget darüber, dass sie abgezogen
ist. Die Kennzahlen oben im Bereich Rücklagen zählen die bisherigen aufbauenden Budgets mit.

**Eine Rücklage findet ihre Ausgaben über ihre Kategorie.** Jede Ausgabe in dieser Kategorie
und ihren Unterkategorien trägt sie von selbst; eine Buchung von Hand wählen musst du nicht
mehr. Bei einer schon bestehenden Rücklage gilt das ab dem Tag des Updates. Jede Rücklage
braucht deshalb eine Kategorie — eine ältere ohne bleibt, wie sie ist, bis du sie
bearbeitest, und wird weiter mit ihrer Buchung ausgebucht. An der Kategorie eines
monatlichen Budgets lässt sich keine neue Rücklage anlegen und umgekehrt; nimm dafür eine
Unterkategorie. Eine geänderte Rate gilt ab dem Monat, den du wählst, wie beim Budget.

**Eine Rücklage wird abgeschlossen statt ausgebucht** — mit dem Kauf oder am Ende des
Urlaubs. Der Dialog zeigt, was am gewählten Tag angespart und getragen ist, und lässt wählen,
ob sie neu beginnt oder endet. Was übrig ist, wird auf dem Konto frei; kein Monat ändert
sich dadurch. Ein Minus hat seinen Monat schon gekostet. „Schon abgeschlossen" zeigt jeden
Abschluss, auch frühere Ausbuchungen und beendete Rücklagen.

**Jeder Bereich schlägt nur vor, was in ihm landet.** Unter Budgets stehen nur
Budgetvorschläge. Für eine Kategorie, in der selten etwas anfällt, dann aber viel, steht der
Vorschlag im Bereich Rücklagen; „übernehmen" öffnet dort eine Rücklage, die weiterläuft. Was
du schon verworfen hattest, bleibt verworfen.

**Verträge zeigen, was sie den Monat kosten**, neben dem Betrag je Fälligkeit. Über der
Liste stehen geplante Ausgaben und Einnahmen je Monat statt „Pro Monat" und „Pro Jahr".

**Vorsorge mit Ziel kostet die Sparrate des Ziels.** Gibt es ein Vorsorgeziel, zählt die
Zeile „Vorsorge und Anlage" dessen nötige Sparrate; was du wirklich überwiesen hast, steht
unter „Und auf dem Konto?".

**Am Handy** steht unten eine Leiste mit Übersicht, Buchungen, Rücklagen, Budgets und
„Mehr" für alle anderen Bereiche. Die Übersicht zeigt den laufenden Monat ganz oben, „Damit
die Zahlen stimmen" als eine Zeile zum Aufklappen. In Tabellen trägt die zweite Zeile die
Namen ihrer Werte und lässt sich bedienen; Knöpfe und Felder sind gross genug für den
Finger, und beim Antippen eines Formularfeldes zoomt das iPhone nicht mehr. Die
Import-Inbox bricht schmal ebenso um. Noch nicht fertig: Vermögen, Analyse und die
Kategorien in den Einstellungen sind schmal breiter als der Bildschirm, und das Suchfeld
der Inbox zoomt beim Antippen noch.

**Kein „Alpha" mehr neben der Version.** Dass die App noch nicht stabil ist, sagt die 0
vorne. Das Datenschema ändert sich weiter, aber eine Migration überführt den Bestand, statt
etwas wegzunehmen.

**Vorabversionen heissen „Vorab"** statt „Beta" — im Abzeichen neben der Version und am
Schalter „Vorabversionen erhalten". Wer den Schalter eingeschaltet hat, behält ihn.

### Behoben

**Die Liquiditätsvorschau** hörte am ersten Monatswechsel auf zu rechnen; Termine im
Folgemonat fehlten.

**Die wöchentlichen Sicherungen** waren um einen Monatswechsel kürzer als sieben Tage und
reichten deshalb weniger weit zurück.

**Am Handy** wurden Beträge mit Tausenderstelle und Spaltenköpfe abgeschnitten.

## [0.30.0] — 2026-11-13

Die fertige Fassung der sechs Betas. Wer eine davon hat, bekommt gegenüber beta.6 nichts
Neues — nur Windows hat wieder ein Installationspaket, das bei beta.6 fehlte. Wer von
0.29.x kommt, findet hier das Wichtigste; die Einzelheiten stehen in den Abschnitten der
Betas darunter. **Eine Migration** (75): sie legt die Tabelle der Trainingsläufe an und
ändert sonst nichts.

### Neu

**Umbuchungen werden erkannt.** Zwei Buchungen mit exaktem Gegenbetrag auf zwei eigenen
Konten verbindet die App selbst; „Paarung lösen" ist der Weg zurück.

**Kontobelegung.** Eine Rechnung verteilt jeden Kontostand auf Rücklagen und aufbauende
Budgets. Im Kontoauszug steht dafür die Spalte „frei" und je Konto die Karte „Gebunden
auf …".

**Neuer Datenschlüssel** unter Einstellungen → Verschlüsselung, nicht nur eine neue
Passphrase.

**Dunkles Schema**, nach der Einstellung des Systems.

**Aktualisierung auf Knopfdruck** unter Einstellungen → Über die App.

**Erkennung, die sich erklärt:** an jeder Buchung steht, welche Wörter den Ausschlag
gaben, und jedes Training wird aufgezeichnet.

### Geändert

**Die Navigation ist nach Wichtigkeit sortiert.** Der Kontoauszug heisst „Buchungen" und
steht in der Verwaltung.

**Die Monatskarten der Übersicht** lassen Umbuchungen zwischen eigenen Konten heraus,
führen Rücklagen als Monatsrate und Budgets getrennt nach monatlich und aufbauend.

**Die Analyse steht in Registern** — Verlauf, Kategorien, Ausblick, Befunde, Depot —, jedes
mit eigenem Zeitraum.

**Ein Budget in einem Budget** nimmt dem äusseren nichts mehr weg: zwei Töpfe, nicht einer.

**Die Oberfläche ist neu gebaut**: klickbare Zeilen, Dialoge, Reiter und Aufklapptabellen
sehen überall gleich aus und sind mit der Tastatur bedienbar. Buchungen stehen unter
Budgets und Kategorien in derselben Liste.

**Eine Migration läuft ganz oder gar nicht.**

### Entfernt

Die Karte „Da ist etwas zu tun" oben in der Übersicht.

## [0.30.0-beta.6] — 2026-11-12

Feinschliff aus dem Test von beta.4, und Buchungen sehen unter Budgets und in der Analyse
jetzt gleich aus. **Keine Migration.**

### Neu

**Aktualisierung auf Knopfdruck.** Unter Einstellungen → Über die App steht die
installierte Version und daneben „Jetzt prüfen" — vorher wurde nur beim Start geprüft.
Das geht auch, wenn die Prüfung beim Start abgeschaltet ist. Liegt etwas bereit, lässt es
sich dort gleich installieren; ging die Prüfung nicht, steht das da, statt „aktuell" zu
behaupten.

### Geändert

**Einstellungen neu geordnet.** „Personalisierung" fasst Sprache & Währung und Personen
zusammen, „Über die App" Aktualisierung und Experimente. Verschlüsselung und Export haben
ordentliche Abstände zwischen und in ihren Karten.

**Eine Liste für Buchungen.** Unter einem Budget (Übersicht, Budgets) und unter einer
Kategorie (Analyse) stehen dieselben Spalten: Datum, Buchung mit Vertrag, Kategorie,
Verwendungszweck, Konto, Betrag. Der Betrag trägt überall sein Vorzeichen, auch unter einem
Budget. Kategorie und Konto fallen weg, wenn alle Zeilen dieselben tragen. Eine Buchung
heisst überall gleich: eigene Notiz, sonst Empfänger, sonst Verwendungszweck.

**Übersicht:** unter einem aufgeklappten Budget keine Summenzeile mehr — der Betrag steht
schon in der Zeile darüber. Im Budget-Verlauf heisst sie jetzt „Summe" und trägt das
Vorzeichen.

**Buchungen:** die ganze Zeile öffnet die Buchung, und der Name ist als Link gesetzt. Der
Kategoriefilter steht kompakt in der Filterleiste. Die Markierung „Verlauf" an den Zeilen
ist weg; der Verlauf steht wie bisher im Dialog.

**Konten verwalten:** je Konto nur noch der Kontostand. Anfangsbestand und Bewegungen
pflegt der Bearbeiten-Dialog bzw. zeigt der Kontoauszug.

**Training:** im Erkennungsmodell steht jede Auswertung in einer eigenen Karte.

### Behoben

**Ein eingeschaltetes Experiment** (etwa Training) erschien erst nach einem Neustart in der
Navigation.

## [0.30.0-beta.5] — 2026-11-12

Die Oberfläche ist neu gebaut, die Analyse neu geordnet, und der Datenschlüssel lässt sich
wechseln. **Keine Migration** — aber Migrationen laufen ab jetzt anders (siehe unten), und
die Übersicht rechnet ihre Budgetliste anders.

### Neu

**Neuer Datenschlüssel.** Unter Einstellungen → Verschlüsselung lässt sich der Schlüssel
selbst erneuern, nicht nur die Passphrase — für den Fall, dass der Wiederherstellungscode
in fremde Hände geraten sein könnte. Die Datenbank und die Sicherungen werden dabei neu
verschlüsselt; ein unterbrochener Wechsel wird beim nächsten Entsperren zu Ende geführt.

**Dunkles Schema.** Die App folgt der Einstellung des Systems.

**Analyse, neu geordnet.** Die Register sind unabhängig voneinander; ein Zeitraum, den du in einem wählst,
gilt nur dort.
- **Verlauf:** ein Klick auf einen Monat schlüsselt ihn darunter auf, nach Kategorien oder
  Hauptgruppen, jede Zeile mit ihrem Anteil am Monat.
- **Kategorien:** eine Auswertung über die Zeit — Ø je Monat, Summe, Anteil und Trend je
  Kategorie, darüber die Aufteilung als Balken. Ein Klick zeigt den Verlauf der Kategorie
  und ihre Buchungen.
- **Blick nach vorn:** zwölf Monate. Der laufende Monat ist Plan, damit die Linie nicht
  springt. Darunter Einnahmen und Ausgaben je Monat, und je Monat der **tiefste Stand
  innerhalb des Monats** — wann wie viel liquide da sein muss.
- Jeder Chart zeigt beim Überfahren seine Werte.

**Rücklagen:** oben links der Stand (Ziele, Soll heute, tatsächlich da, Deckung), rechts die
Faustformel. Je Rücklage ein Balken mit einem Strich beim Soll von heute.

### Geändert

**Eine Migration läuft jetzt ganz oder gar nicht.** Jede läuft in einer Transaktion;
bricht sie ab, ist nichts von ihr geschehen.

**Klickbare Tabellenzeilen sind überall gleich:** die ganze Zeile reagiert, der Name in
der ersten Spalte sieht aus wie ein Link. Zeilen, bei denen ein Klick nichts tut, sehen
auch nicht danach aus. Zeilen lassen sich mit der Tastatur öffnen.

**Knöpfe, Dialoge, Reiter und Auswahlfelder** sind mit der Tastatur bedienbar: der Fokus
bleibt im Dialog und kehrt danach zurück, Pfeiltasten wechseln die Reiter.

**Die Budgetliste der Übersicht rechnet über alle Konten**, wie der Bereich Budgets. Die
Zeilen „Budgets monatlich" und „Budgets aufbauend" der Monatskarten bleiben bei den
liquiden Konten und können deshalb weniger zeigen als die Liste darunter.

### Behoben

**Aufbauende Budgets auf einem Rücklagenkonto** sahen in der Übersicht ihre eigenen
Ausgaben nicht: der Balken stand auf null, der Stand wuchs nur. Im Budget-Verlauf zählen
die Ausgaben eines Monats jetzt im selben Monat, nicht erst im nächsten.

**In den aufgeklappten Monatskarten** stand ein Platzhaltertext statt der Tabelle.

**Die Faustformel der Rücklagen** fehlte ganz, solange kein Vertrag mit Einnahmen da
ist — jetzt steht der Bogen da und sagt, was fehlt.

**Statt einer weissen Seite** erscheint bei einem Fehler eine Meldung; die Navigation
bleibt stehen.

## [0.30.0-beta.4] — 2026-11-10

Budgets rechnen verschachtelt richtig, die Kategorie-Erkennung misst ehrlich und erklärt
sich, und was aufklappt, sieht überall gleich aus. **Eine Migration** (75): sie legt die
Tabelle der Trainingsläufe an und ändert sonst nichts.

### Behoben

**Ein Budget in einem Budget nimmt dem äusseren nichts mehr weg.** Liegt „Tanken" (100 €)
in „Mobilität" (50 €), gelten die 50 € für alles in Mobilität ausser Tanken und die 100 €
fürs Tanken — zwei Töpfe. Vorher wurde der Betrag des inneren vom äusseren abgezogen; war
er grösser, sank ein aufbauendes Budget jeden Monat, ohne dass etwas ausgegeben wurde.

### Geändert

**Die Trefferquote der Erkennung wird ehrlicher gemessen** und fällt dadurch niedriger aus:
trainiert auf dem Älteren, geprüft an den jüngsten Buchungen — und an von Hand gesetzten
Kategorien, sobald es genug davon gibt. Neben dem blinden Raten steht als zweite
Vergleichslinie „dieselbe Kategorie wie beim Empfänger üblich"; dazu Precision, Recall und
F1 je Kategorie, Macro-F1 und wie verlässlich die angegebene Sicherheit ist.

**Was aufklappt, ist überall dieselbe Tabelle** — die Buchungen eines Budgets, einer
Kategorie in der Analyse und die Posten der Monatskarten. Die Zeilen lassen sich auch mit
der Tastatur öffnen.

### Neu

**Warum A und nicht B.** An jedem Fehlgriff im Training, an jeder Buchung und in der
Review steht, welche Wörter den Ausschlag gaben — gerechnet gegen die richtige (oder
zweitbeste) Kategorie, mit der Grundneigung als eigener Zeile und dem Hinweis, wo ein Wort
in deinen Buchungen sonst vorkommt.

**Trainingsläufe werden aufgezeichnet.** Nach jedem Training steht, was sich gegenüber dem
vorigen geändert hat — an Quellen und ausgeschlossenen Wörtern, und welche Zeilen dadurch
richtig oder falsch geworden sind. Dazu eine Tabelle der letzten Läufe.

## [0.30.0-beta.3] — 2026-11-09

Zweite Runde nach dem Live-Test. Keine Migration — der Bestand bleibt, wie er ist; manches
wird anders gerechnet.

### Geändert

**Die Monatskarten lassen Umbuchungen zwischen deinen Konten ganz heraus.** Eine
Überweisung aufs Tagesgeld-, Spar- oder Rücklagenkonto bewegt eigenes Geld und ist kein
Abzug — gleich, wie das Zielkonto eingestuft ist. „Sparen & Vorsorge" heisst jetzt
„Umbuchungen nach außen" und zeigt nur noch Geld, das auf ein Konto geht, das die App
nicht kennt.

**Die Rücklagen stehen als Raten in den Monatskarten.** Je Rücklage ihre Monatsrate, als
Abzug — auch wenn noch nichts überwiesen wurde. Ist das Ziel erreicht, bindet sie nichts
mehr. Aufbauende Budgets planen ihre Rate wieder selbst.

**Budgets werden je Budget nach Art getrennt**, nicht mehr nach dem obersten Budget eines
Baums — in den Monatskarten, in der Übersicht und im Bereich Budgets. Hängt ein Budget
unter einem der anderen Art, steht dessen Name daneben. Im Bereich Budgets stehen beide
Arten in einer Karte nebeneinander, mit schlankeren Zeilen, damit der Verlauf nach dem
Klick gleich darunter beginnt.

**Rücklagen: Tacho und Eingänge zählen auch Konten, denen eine Rücklage zugeordnet ist**,
nicht nur solche der Klasse Rücklage. Vorher stand der Tacho auf null, wenn die Rücklagen
auf einem anders eingestuften Konto lagen. Er misst den Kontostand, nicht die Deckung.

**Analyse: Die Filter stehen am Reiter, den sie einstellen.** Verlauf und Kategorien
haben Monat und Zeitraum an ihrer Karte, Befunde und Depot den Zeitraum, der Ausblick
keinen. Die Kennzahlen stehen im Verlauf.

**Neben der Version steht bei einer Beta „Beta"**, nicht mehr „Alpha".

## [0.30.0-beta.2] — 2026-11-08

Eine Runde Feinschliff nach dem ersten Blick auf die Beta. Keine Migration — der Bestand
bleibt, wie er ist; manches wird anders gerechnet.

### Geändert

**Die Navigation ist nach Wichtigkeit sortiert.** Oben Übersicht, Budgets, Verträge,
Rücklagen, Analyse. Der Kontoauszug heisst jetzt „Buchungen" und steht in der Verwaltung —
vorher hiessen zwei Einträge „Konten".

**Die Monatskarten der Übersicht rechnen Umbuchungen am Kreis der verfügbaren Konten.**
Eine Umbuchung zwischen zwei verfügbaren Konten steht in keiner Zeile mehr. Eine aufs
Rücklagenkonto steht in der neuen Zeile „Rücklagen", geplant und gebucht — vorher blieb
dort das Gebuchte leer, obwohl das Geld geflossen war. Was auf Vorsorge-, Spar- oder
Investmentkonten geht, bleibt unter „Sparen & Vorsorge". Budgets stehen in zwei Zeilen,
monatlich und aufbauend.

**Rücklagen: „eingegangen" statt „geflossen".** Gezählt wird jetzt jede Einzahlung auf ein
Rücklagenkonto, Zinsen eingeschlossen, und die Buchungen stehen darunter. Eine Umbuchung
auf ein Vorsorgekonto zählt nicht mehr als Rücklage. Die Faustformel zeigt als Tacho, wie
weit der Stand der Rücklagenkonten an sie heranreicht.

**Die Analyse steht in Reitern:** Verlauf, Kategorien, Ausblick, Befunde, Depot. Zeitraum
und Monat sitzen im Kopf und gelten für alle.

**Budget-Verlauf:** beim monatlichen Budget der Rahmen als Linie, beim aufbauenden der Stand
als Verlauf — statt eines Schattenbalkens. Die Buchungen eines Monats haben einen Kopf und
lassen sich zuklappen.

**Verträge lassen sich nach Art filtern** (Abo, Dauervertrag, Umbuchung).

### Entfernt

Die Karte „Da ist etwas zu tun" oben in der Übersicht. Mit ihr geht auch der Hinweis auf
einen lange zurückliegenden Abruf; der Knopf zum Abrufen bleibt im Kopf der Übersicht.

## [0.30.0-beta.1] — 2026-11-07

Die erste Vorabversion. Drei Dinge, die am echten Bestand noch nie gelaufen sind.

### Neu

**Umbuchungen werden erkannt.** Was man bisher von Hand paaren musste, verbindet die App
selbst: zwei Buchungen mit exaktem Gegenbetrag auf zwei eigenen Konten, höchstens 14 Tage
auseinander. Zwei Bankzeilen müssen sich dabei ausweisen, mindestens eine nennt per IBAN
das andere Konto; bei einer Buchung von Hand gibt es diesen Beleg nicht, da genügt das
Übrige. Nennt ein Beleg eine fremde Gegenseite, ist es nie eine Umbuchung. Beide Zeilen
werden als noch anzusehen markiert, und „Paarung lösen" ist der Weg zurück: eine gelöste
Paarung kommt nicht wieder. Gesucht wird nur von neuen Buchungen aus, der Altbestand
bleibt, wie er ist.

**Die Gegenseite hat bei jedem Abruf dieselbe Form.** Nennt die Bank keine IBAN, sondern
Bankleitzahl und Kontonummer, rechnet die App sie um. Die Rohwerte bleiben am Beleg. Zeilen
ohne IBAN bekommen dafür beim nächsten Abruf einmalig einen zweiten Beleg, soweit die
Bank sie noch liefert.

**Kontobelegung: wem das Geld auf einem Konto gehört.** Eine zentrale Rechnung verteilt den
Kontostand auf Rücklagen und aufbauende Budgets, bei Unterdeckung anteilig. Im Kontoauszug
steht das als Spalte „frei" und als Karte „Gebunden auf …". Die Rücklagen-Deckung rechnet
damit nicht mehr denselben Euro doppelt.

**Abrufen direkt aus der Übersicht.** Der Knopf steht im Kopf des Bereichs, sobald es einen
Bankzugang gibt, und „Da ist etwas zu tun" meldet jeden Zugang, dessen letzter Abruf eine
Woche oder länger her ist.

### Geändert

Budgets stehen in der Übersicht und im Bereich Budgets getrennt nach Art. Ein Budget auf dem
Rücklagenkonto führt in der Übersicht seine Zeile und trägt seine Ausgaben, statt sie unter
„Sonstiges" zu lassen.

## [0.29.3] — 2026-11-07

Der Weg, eine neue Fassung am echten Bestand zu prüfen, bevor sie alle bekommen. Für alle,
die den neuen Schalter nicht umlegen, ändert sich nichts.

### Neu

**Betaversionen erhalten** unter Einstellungen → Aktualisierung, ab Werk aus. Wer es
einschaltet, bekommt ab dem nächsten Start auch Vorabversionen angeboten. Eine Beta läuft
auf dem echten Bestand und kann Fehler enthalten. Ausschalten nimmt eine installierte Beta
nicht zurück: sie bleibt, bis eine neuere reguläre Fassung erscheint, und die kommt dann
von selbst.

**Die Release-Notizen sagen jetzt, was sich geändert hat.** Bis hierher stand an jedem
Release derselbe allgemeine Text; er zieht sich seinen Abschnitt jetzt aus dem Changelog.

## [0.29.2] — 2026-11-07

Eine Sicherheitsaktualisierung, sonst nichts. **Wer 0.29.1 geladen hat, sollte
aktualisieren.**

### Behoben

**`rustls` auf 0.23.46, `rustls-webpki` auf 0.103.16, die mitgelieferten
Wurzelzertifikate auf 1.0.11.** Beide Wege, die diese App nach draussen nimmt — der
Bankabruf und die Update-Pruefung —, laufen ueber diese Kisten. Behoben sind vier Meldungen
zu `rustls` (RUSTSEC-2026-0346 bis -0349), darunter eine unauthentifizierte
Server-Antwort, die spaetere Verbindungen auf klassischen Schluesselaustausch herabstufen
konnte, sowie drei zur Zertifikatspruefung (RUSTSEC-2026-0381, -0382, -0383):
Zwischenzertifikate, denen nicht mehr vertraut wird, konnten noch angenommen werden.

Dazu `tokio` auf 1.54.1 (RUSTSEC-2026-0386) und `async-executor` auf 1.14.1 — weg von einer
Fassung, die ihr Autor zurueckgezogen hat.

### Bewusst nicht behoben

Vier Meldungen zu `zip` 4.6.1 (RUSTSEC-2026-0367, -0368, -0369, -0429) stehen mit
Begruendung in `deny.toml`. Die Kiste gibt es nur im Windows-Bau, unter dem Updater. Sie
packt erst aus, nachdem die Signatur eines Updates geprueft ist, und das Windows-Release
ist eine `.exe`, kein Archiv. Die Behebung haengt an einem groesseren Tauri-Update und kommt
mit diesem.

## [0.29.1] — 2026-09-22

Eine Sicherheitsaktualisierung, sonst nichts.

### Behoben

**`rustls` aus RUSTSEC-2026-0285 gehoben** (0.23.43 auf 0.23.45): TLS-1.3-Handshake-
Nachrichten wurden ueber Verschluesselungsgrenzen hinweg akzeptiert. Die Kiste liegt nicht
am Rand, sondern in beiden Wegen, die diese App nach draussen nimmt — unter dem Bankabruf
und unter der Update-Pruefung. **Wer 0.29.0 geladen hat, sollte aktualisieren.**

Gefunden hat es der woechentliche Lauf der Lieferketten-Pruefung, einen Tag bevor hier
jemand etwas getippt hat. Genau dafuer gibt es ihn: beide Advisory-Datenbanken aendern
sich ohne unser Zutun, und ein Lauf, der nur bei einem Push startet, findet so etwas erst
beim naechsten Commit.

Dazu `chacha20` von 0.10.1 auf 0.10.2 — weg von einer Fassung, die ihr Autor
zurueckgezogen hat.

## [0.29.0] — 2026-09-22

Die Gegenrichtung. Es gab zwei Exporte und keinen Weg zurueck — die schwierigere Haelfte
stand seit Wochen als offene Frage da. Jetzt laesst sich beides wieder einlesen, und der
Bestand nimmt dafuer keinen eigenen Weg, sondern denselben wie eine Bankdatei. Daneben:
ein Konto laesst sich loswerden, ohne seine Vergangenheit mitzunehmen, und zwei Vertraege
beim selben Einzieher sind endlich zu trennen.

### Neu

**Eine Ordnung einlesen.** Eine Datei `konfiguration-….json` — aus einem anderen Bestand,
von einem anderen Rechner — legt die Kategorien an, die es hier noch nicht gibt. Erst
siehst du, was passieren wuerde („neu", „schon da", „abweichend"), dann entscheidest du.
Verglichen wird ueber den NAMEN, nicht ueber den Pfad: laege „Miete" hier unter
„Fixkosten" und dort unter „Wohnen", entstuende sonst eine zweite Kategorie desselben
Namens — und der Name ist die Angabe, ueber die diese App Kategorien ueberall aufloest.
**Es wird nur angelegt, nie geaendert:** was es unter dem Namen schon gibt, bleibt so, wie
du es eingerichtet hast. Abweichungen werden gezeigt statt ausgefuehrt.

**Einen Bestand einlesen.** Eine Datei `bestand-….json` ist ab jetzt eine QUELLE im
Import-Bereich, neben dem Finanzguru-Export. Damit laeuft sie durch dieselbe Strecke wie
eine Bankdatei: Kontozuordnung, Dublettenpruefung, Inbox, verbuchen. Nichts erscheint im
Konto, ohne dass jemand hingesehen hat. Zwei Dinge ueberleben den Weg durch die Inbox
nicht, und der Import sagt es dazu: die Aufteilung einer Buchung (sie kommt mit ihrem
Gesamtbetrag) und die Paarung einer Umbuchung (beide Beine kommen einzeln). Der Export
traegt dafuer jetzt den NAMEN der Kategorie neben ihrer Id — ohne ihn kam jede Zeile
kategorielos an, obwohl die Einsortierung in der Datei stand.

**Ein Konto stilllegen, statt es loeschen zu muessen.** Ein Konto, in das je importiert
wurde, war ueber die Oberflaeche nie wieder loeschbar; was ankam, war „FOREIGN KEY
constraint failed". Meistens ist Loeschen aber gar nicht gemeint: ein Konto, das es nicht
mehr gibt, soll seine Buchungen BEHALTEN und nur aufhoeren, ueberall mitzukommen. Genau
das ist der neue Zustand. Ein stillgelegtes Konto zaehlt im Rueckblick unveraendert weiter
— Monatskarten, Budgets, Analyse, Auszug —, faellt aber aus jeder Vorausschau und aus
jeder Auswahl heraus.

**Ein Symbol, ein Dialog.** „Aufloesen" steht in jeder Kontozeile und bietet an, was
gerade moeglich ist: stilllegen, wieder aufnehmen, endgueltig loeschen. Was an dem Konto
haengt und was dabei verlorengeht, steht davor da — der Dialog IST die Rueckfrage, eine
zweite kommt nicht. Ein leeres Konto darf direkt gehen; die Abfolge schuetzt eine
Geschichte, und wo keine ist, kostet sie nur einen Umweg.

**Zwei Vertraege beim selben Einzieher auseinanderhalten.** Zwei Policen derselben
Versicherung tragen dieselbe Glaeubiger-ID und denselben Namen; die Policennummer als
weiteres Merkmal einzutragen half nicht — sie verengte die Regel nicht, sie erweiterte
sie. Ein Merkmal kann jetzt **Pflicht** sein (alle Pflichtmerkmale muessen treffen, von
den uebrigen genuegt eines), und dazu gibt es ein **Faelligkeitsfenster**: „im Maerz",
„zwischen dem 1. und dem 5.". Beides wiederholt sich jedes Jahr bzw. jeden Monat und ist
ausdruecklich etwas anderes als „gueltig ab/bis".

**Was die Lupe misst, steht jetzt in der Regel.** Uebernimmst du einen Vorschlag, kommen
Termin und Betragsspanne mit — vorher las man sieben gemessene Werte und bekam zwei davon.
Der Erkennungsabschnitt steht ausserdem schon beim ANLEGEN da: wer einen Vertrag von Hand
erfasste, bekam bis dahin eine Regel zugeschrieben, ohne sie je zu sehen.

**Die Kategorie eines Vertrags rueckwirkend auf seine Zahlungen.** Ein frisch erfasster
Vertrag bekommt seine Zahlungen von Jahren zurueck zugeordnet — und die behalten die
Kategorie, die sie damals bekamen. Ein Haken im Dialog zieht sie nach. Er ist bei jedem
Oeffnen wieder aus und passiert nie von selbst: eine Vertragszuordnung ist eine Aussage
ueber die Zugehoerigkeit, keine Erlaubnis zur Massenaenderung an gebuchten Daten.

**Der erste Budgetbetrag gilt ab dem Monat, den du angibst.** Das Feld „Gilt ab" steht
jetzt bei beiden Budgetarten. Ein monatliches Budget begann vorher zwangslaeufig im
laufenden Monat — wer eines fuer etwas anlegte, das schon laeuft, sah jeden Monat davor
mit Rahmen 0 und lauter Ueberziehungen, die nie welche waren.

**Das zuletzt gewaehlte Konto bleibt gewaehlt.** Der Bereich Konten ist der, in dem man
sich aufhaelt: hinsehen, woanders nachschlagen, zurueckkommen. Danach stand wieder das
erste Konto der Liste da.

### Geaendert

**Die Kontogruppen gehen in der Kontoklasse auf.** Zwei Felder beantworteten dieselbe
Frage — wofuer ist dieses Konto da —, und nur eines davon galt: die Klasse entscheidet
ueber die liquiden Mittel, die Gruppe entschied nichts. Die Klasse traegt dafuer fuenf
Werte statt drei: **Liquiditaet, Ruecklagen, Vorsorge, Sparen, Investment**. Verfuegbar
ist weiterhin genau eines davon, die vier anderen sind fuer jede Rechnung dasselbe.

> **Was dabei wegfaellt:** ein Konto lag in beliebig vielen Gruppen und liegt in genau
> einer Klasse. Angelegte Gruppen werden beim naechsten Start entfernt und sind nicht
> wiederherzustellen. Die Konten selbst und alles, was an ihnen haengt, bleiben unberuehrt.

**Der Export landet im Download-Ordner.** Vorher schrieb er ins App-Datenverzeichnis:
sicher und unauffindbar, und damit an der Aufgabe vorbei — eine Exportdatei ist dazu da,
weitergegeben zu werden. Das Ziel bestimmt weiterhin nicht der Webview; nur das
Verzeichnis ist ein anderes. Der volle Pfad wird weiter angezeigt, denn „im
Download-Ordner" hilft nicht, wenn dort dreihundert Dateien liegen.

**Eine Farbregel fuer die ganze Auswertung.** Dort liefen zwei Farbsprachen nebeneinander,
die beide dasselbe Rot malten: die eine meinte „Geld geht raus", die andere „sieh hin".
Weil sie gleich aussahen, konnte niemand die Frage beantworten, die eine rote Zahl stellt.
Jetzt entscheidet eine Stelle, und eine ungerichtete Groesse — Prozent, Monate, Anzahl —
wird nie gruen: ein Dauergruen liest nach zwei Wochen niemand mehr, und dann faellt das
Rot daneben auch nicht mehr auf.

**Die Uebersicht liegt in zwei Kartenpaaren.** Oben, was den laufenden Monat betrifft
(Budgets neben Vorschau), unten die Bestaende, die von keinem Monat abhaengen (Depot neben
den Staenden je Kontoklasse). Die Budgets rutschten vorher unter den Falz.

**Das Wort „Depot" hinter dem Depotwert ist weg.** Die Typ-Spalte derselben Zeile sagt es
bereits.

### Behoben

**Ausgaben waren in der Auswertung immer rot**, Einnahmen immer gruen — unabhaengig davon,
was in der Zeile stand. Ein Rest der zwei Farbsprachen; beides sagte damit nichts mehr aus.

**Die Versionsnummer stand im Lockfile falsch.** `package-lock.json` traegt sie zweimal,
und wer sie von Hand hebt, hebt sie dort nicht mit — `npm ci` prueft die Aufloesung der
Abhaengigkeiten, nicht die eigene Nummer des Wurzelpakets. Das Release lief durch, und die
Zahl stand falsch da.

**Die Kategorie-Festlegung geisterte noch durch den Nutzertext.** Die Abgleich-Karte nannte
„eine neue Festlegung" als eines der Dinge, die nur nach vorn wirken — wer das las, suchte
eine Funktion, die es seit zwei Wochen nicht mehr gibt.

## [0.28.0] — 2026-09-09

Die Runde am Beleg. Zwei stille Datenverluste im Import — einer, der die Bankfassung einer
Zahlung wegwarf, und einer, der einen ganzen Lauf ins Leere laufen liess. Beide sahen im
Betrieb gleich aus: der Lauf meldete „nichts Neues", und das war die richtige Meldung fuer
den falschen Vorgang.

### Neu

**Eine Zahlung hat jetzt mehrere Belege.** Wer erst aus einer Fremdsoftware importiert und
danach dieselben Monate bei der Bank abruft, bekam bisher nur eine Fassung: die zweite
wurde in die vorhandene Zeile hineingeschrieben, soweit dort Felder fehlten, und der Rest
verschwand. Jetzt legt sich jede weitere Fassung als eigener Beleg daneben, unveraendert
so, wie ihre Quelle sie geliefert hat.

Welcher Wert dann gilt, entscheidet nicht mehr das Schreiben, sondern das **Lesen** — bei
jedem Zugriff neu, nach einer Rangfolge, die an einer Stelle steht: Bankabruf CAMT, dann
MT940, dann Fremdsoftware. Die Bank ist die Quelle einer Zahlung, eine Fremdsoftware
erzaehlt sie nach; sie normalisiert, kuerzt und laesst weg, was sie nicht braucht. Eine
Laengenregel fuer den Verwendungszweck gibt es dabei ausdruecklich **nicht**: eine
Fremdsoftware haengt ihren eigenen Block an und hat damit oft die laengste Fassung, ohne
die genaueste zu sein.

**Der Buchungsdialog zeigt die Belege**, sobald es mehr als einen gibt — der staerkste
vorn, mit Quelle, Format und Lauf daneben. Wer wissen will, woher ein Wert stammt, sieht
dort nach statt zu raten.

**Abruf und Import zaehlen „Beleg ergaenzt" getrennt.** „Schon bekannt" heisst ab jetzt nur
noch eines: diese Fassung lag in genau dieser Form schon von dieser Quelle vor. Was etwas
beitraegt, steht in einer eigenen Zahl — vorher fiel beides in denselben Topf, und man sah
einem Lauf nicht an, ob er etwas gebracht hatte.

**„Steht auch auf «Konto»".** Die Dublettenpruefung beantwortet eine dritte Frage: liegt
dieselbe Zeile derselben Quelle auf einem ANDEREN Konto? Sie ist die einzige der drei, die
ueber die Kontogrenze sieht, und sie darf es, weil sie nicht schaetzt — die beiden anderen
vergleichen mit Unschaerfe, und fuer eine Schaetzung ist die Kontogrenze eine Vorbedingung.
Der Befund steht in der Inbox, im Kontoauszug und im Buchungsdialog, jeweils mit dem Namen
des anderen Kontos.

### Behoben

**Der Bankabruf verlor die Fassung der Bank.** Erkannte der Dublettenfinder eine Zahlung
wieder, wurde die eingehende Zeile weggeworfen und die vorhandene um ihre fehlenden Felder
ergaenzt. Was die Bank strukturiert liefert und eine Fremdsoftware nicht kennt, war damit
weg — und ein Institut haelt Umsaetze nur begrenzt vor, also nicht wiederzubeschaffen. Der
Abruf meldete dabei „0 neu" und sah aus wie ein gewoehnlicher Fehlschlag.

**Dieselbe Datei auf ein anderes Konto einzulesen tat still gar nichts.** Jede Zeile fand
sich ueber ihre Buchungs-ID auf dem alten Konto wieder, der Beleg trug nichts Neues, und
der Lauf meldete „0 neu, alles Dubletten" — auf einem Konto, das gerade erst angelegt und
leer war. Kein Hinweis, kein Weg zurueck. Die Kontogrenze gilt jetzt auch fuer die
Buchungs-ID der Quelle; was dabei entstehen kann — dieselbe Zeile auf zwei Konten — ist
kein blinder Fleck mehr, sondern der neue Befund oben.

**Der Release-Text nannte Plattformen, die nicht am Release hingen.** Bei 0.27.0 stand ein
Abschnitt „Windows (.exe)" ueber einer Datei, die es nicht gab. Derselbe Schaden, gegen den
der Signierungs-Zweig gebaut wurde, nur eine Spalte weiter: ein Text, der etwas zusichert,
was das Release nicht haelt. Er wird jetzt aus den tatsaechlich hochgeladenen Artefakten
gebaut, nicht aus den Job-Ergebnissen — ein gruener Job ohne Datei ist moeglich, eine Datei
ohne Datei nicht.

**Zwei Waechter konnten auf Windows keine Pfade mehr lesen**, und der zweite Fall war der
schlimmere: der Doku-Waechter meldete jeden Verweis als tot (laut und falsch, aber
sichtbar), der Schicht-Waechter dagegen lief GRUEN ueber eine leere Menge. Ein Waechter,
der nichts sieht, ist schlimmer als keiner — er beruhigt. Dazu kommt deshalb ein Test, der
die leere Menge selbst zum Fehler macht.

### Geändert

**Ein Beleg wird nach dem Anlegen nicht mehr beschrieben — ohne Ausnahme.** Die Zusicherung
stand schon da, hatte aber eine: das Ergaenzen. Die faellt ersatzlos weg, und damit wird die
Unveraenderbarkeit strenger als vorher statt nur anders begruendet.

**Gespeichert wird ein Beleg, wenn er etwas Neues traegt** — verglichen wird der INHALT
gegen die Belege derselben Quelle an dieser Zahlung. Ein Schluesselvergleich reichte dafuer
nicht: der Roh-Hash deckt fuenf Felder ab und aendert sich nicht, wenn eine Quelle eine
Spalte nachliefert. Genau dieser Fall — Tabelle erweitern, Datei erneut einlesen — war der
Grund, aus dem es das Ergaenzen einmal gab.

### Innen

- **Migration 71**: `umsatz_roh.zahlung_id` — die Beziehung Beleg zu Zahlung wird 1:n.
  `umsatz_verarbeitung` haengt an der Zahlung, nicht mehr am Beleg.
- Die Ausschlussliste in `zusammenfuehren` ist **ausfuehrbar** statt nur typisiert: sie
  kopierte zur Laufzeit alles, was am Objekt stand, und ein ganzer Umsatz als Beleg brachte
  damit Status und Verbuchung mit.
- Der JOIN auf `import_lauf` ist ein LEFT und kein INNER — ohne Lauf verschwaende ein Beleg
  sonst spurlos, statt mit schwaechstem Rang dazustehen.
- Der Roh-Hash faellt ohne Konto-IBAN auf die Konto-Id zurueck; vorher trugen zwei Zeilen
  verschiedener Konten denselben. Nachgereicht statt eingesetzt, damit bestehende Hashes
  unveraendert bleiben.
- Der Release-Text liegt in `scripts/release-text.sh` und wird vom Waechter **ausgefuehrt**
  statt gelesen: ein Regex ueber den Workflow haette den Fund nie gemacht, weil dort alles
  Richtige stand — nur eben unbedingt.

## [0.27.0] — 2026-09-06

Die Runde am Bankabruf. Er holt jetzt, was die Bank kennt und noch nicht gebucht hat,
nimmt alles mit, was sie zu einer Zahlung sagt, und sagt selbst, welches Format er
bekommen hat — statt es zu behaupten. Dazu vier Funde aus der Bibliothek, von denen zwei
still Daten verloren haben.

### Neu

**Vorgemerkte Zahlungen.** Was die Bank kennt und noch nicht gebucht hat — die
Kartenzahlung von gestern Abend, die Lastschrift von morgen früh — steht jetzt im
Kontoauszug als eigener Block über den gebuchten Zeilen. Es kostet keinen zusätzlichen
Abruf: die Angaben lagen die ganze Zeit im zweiten Feld derselben Antwort und wurden
weggeworfen.

Sie sind ausdrücklich **keine Buchungen**: eine Vormerkung wird in ein bis drei Tagen zu
einer, mit möglicherweise anderem Betrag, oder sie fällt weg. Im Ledger stünde dieselbe
Zahlung danach zweimal, und der Dublettenfinder hätte nichts, woran er sie erkennt — keine
stabile Kennung, ein veränderlicher Betrag, und bei manchen Instituten nicht einmal ein
Datum. Sie liegen deshalb in einer eigenen Tabelle, in derselben Kategorie wie ein
Kontostands-Anker: eine Beobachtung. Der Bestand eines Kontos wird bei jedem Abruf
vollständig **ersetzt** — was die Bank nicht mehr meldet, gibt es nicht mehr.

**Und sie wirken in der Liquiditätsvorschau.** Eine Vormerkung ist sicherer als jede
Vertragsrate: sie ist bereits geschehen, nur noch nicht verbucht. Der reale Kontostand
rechnet über Buchungen und sieht sie nicht — ohne sie begann die Vorschau also mit Geld,
über das niemand mehr verfügt. Dasselbe meint die Bank, wenn sie neben den Saldo einen
„verfügbaren Betrag" stellt. Was die Bank ausdrücklich **nicht** buchen wird, zählt dabei
nicht mit, wird aber angezeigt: es erklärt, was man im Online-Banking sieht.

**Die Erkennungsregel steht im Vertragsdialog**, und jede Zeile sagt, was sie trifft. Wer
wissen wollte, warum eine Zahlung zu einem Vertrag gehört (oder nicht), musste es bisher
raten.

**Der Dialog schlägt Merkmale aus den Handzuordnungen vor.** Aus den Zahlungen, die
jemand von Hand zugeordnet hat, entstehen Kandidaten für die Merkmalsliste — dieselbe
Messung wie die Vorschau, nur andersherum gelesen. Beleg ist dabei ausschliesslich eine
Zuordnung von Hand: eine Buchung, die die Regel selbst zugeordnet hat, ist ihr Ergebnis,
und sie als Beleg zu nehmen wäre ein Kreis, der langsam driftet. Bewertet wird mit **drei
Zahlen** statt einer Punktzahl — deckt Belege ab, widerspricht einem Nein, trifft sonst
noch etwas: eine Verrechnung daraus wäre geraten und sähe als Zahl aus wie eine Messung.

**Verträge lassen sich im Kontoauszug sammelweise zuordnen.** Mehrere Zeilen wählen, einem
Vertrag zuschlagen — oder ausdrücklich keinem. Das „keinem" ist dabei eine Aussage und
kein Löschen: ohne sie käme ein von Hand korrigierter Fehlgriff der Automatik beim nächsten
Abgleich zurück.

**Was die Bank je Konto freigibt**, steht in der Profilkarte. Die Tabelle darüber sagt,
was das Institut kann — und das ist eine andere Frage: eine Bank kann Depotaufstellungen
beherrschen und sie nur für ein einziges Konto freigeben. Genau an dieser Grenze entstanden
Widersprüche, die vorher niemand auflösen konnte.

**Alles, was die Bank zu einer Zahlung sagt, wird aufgehoben** — auch wo es heute nichts
auswertet: der Buchungsstand (gebucht, vorgemerkt, nur zur Information), ob eine Zeile eine
frühere aufhebt, der Betrag vor der Umrechnung samt Kurs, Gebühren, der Grund einer
Rückgabe, die Zahlungen hinter einer Sammelbuchung und vier weitere Referenzen. Der Grund
ist keine Sammelwut: ein Institut hält Umsätze nur eine begrenzte Zeit vor. Was heute nicht
abgeholt wird, ist für die Vergangenheit nicht nachzuholen, während eine Spalte, die
dasteht und wartet, nichts kostet.

### Geändert

**Das Umsatzformat wird am KONTO entschieden und ausdrücklich angefordert.** Vorher wurde
gefragt, was die Bank kann — eine andere Aussage: sie kann ein Format beherrschen und es
nur für einen Teil ihrer Konten freigeben. Die Bibliothek entschied dieselbe Frage am Konto
und fiel still auf das andere Format zurück; an den Lauf schrieben wir trotzdem das
gewünschte. Weil zwei Felder je nach Format verschiedene Vokabulare tragen und allein über
dieses Etikett deutbar sind, machte das falsche Etikett sie unlesbar — ohne dass irgendwo
ein Fehler auftauchte.

Jetzt wird gefragt, was das Konto anbietet, das Format ausdrücklich angefordert, und was am
Lauf steht, kommt aus der **Antwort** statt aus unserer Anforderung. Eine Festlegung auf ein
Format, das ein Konto nicht anbietet, wird abgewiesen — auf Deutsch, mit dem Konto im Text,
und bevor eine Verbindung aufgebaut wird.

**Die DK-Bankenliste ist aufgefrischt.** Sie stand auf einem Stand vom Mai; die neuere
Ausgabe lag unbearbeitet daneben. Der Erzeugungsschritt nimmt jetzt die jüngste Quelle
statt der erstbesten und schreibt dazu, woraus er erzeugt hat — mit zwei Listen im Ordner
war das vorher ein Zufallsgriff, der einen frischen Stand still durch einen älteren
ersetzen konnte.

**Die Kontenliste beim Einrichten zeigt den Kontoschlüssel.** Eine Bank vergibt denselben
Produktnamen durchaus zweimal — ein Depot und sein Verrechnungskonto etwa —, und weil ein
Depot typischerweise keine IBAN hat, standen dort zwei Zeilen, die wie ein Anzeigefehler
aussahen.

### Behoben

**Ein Verwendungszweck mit Doppelpunkt an der Umbruchstelle kostete den Rest der Zeile.**
MT940 bricht Text nach fester Länge um, ohne auf den Inhalt zu sehen; fiel der Umbruch
hinter einen Doppelpunkt, hielt der Parser die Folgezeile für ein neues Feld — und alles
danach war weg: der Rest des Zwecks und jedes noch nicht gelesene Unterfeld, der
Empfängername darunter. Ohne Fehlermeldung.

**Ein Abruf über mehr als 90 Tage lieferte womöglich nur einen Teil der Buchungen — als
vollständigen Erfolg.** Jenseits dieser Grenze kommt die Antwort der Bank auf der
TAN-Nachricht, und deren „es folgen weitere Daten" wurde überhört. Für einen fortlaufenden
Abruf ist das der teuerste Fehler überhaupt: der Zeiger rückt vor, und der ungeholte Rest
wird für immer übersprungen.

**Eine Sammelbuchung verlor jede Einzelangabe.** Bucht eine Bank mehrere Zahlungen als
einen Posten, liefert sie die Einzelzahlungen als Liste — und jeder Zugriff darauf kam
leer zurück. Name, Referenz und Text jeder Zahlung darin gingen verloren, während dieselben
Zugriffe bei einer einzelnen funktionierten. Sie werden jetzt einzeln gelesen und
weggeschrieben.

**Ein Konto ohne Saldo hiess plötzlich „kann kein Depot".** Die drei Fähigkeitsfragen —
Saldo, Umsätze, Bestände — standen in einem gemeinsamen Versuch: warf die erste, blieben
die beiden anderen auf „kann nicht", ohne je gestellt worden zu sein. Und ohne Saldoabruf
entsteht kein Kontostands-Anker, das Konto steht also auf null. Ein Fehler an einer Stelle,
drei falsche Aussagen. Jede Frage hat jetzt ihren eigenen Versuch, und der Hinweis am Konto
unterscheidet „die Bank gibt nichts frei" von „es liess sich nicht klären".

**Ein Depotkonto ohne Bestand verschwand still.** Es stand in der Kontenliste und tauchte
im Ergebnis nicht mehr auf — ohne dass irgendwo stand, warum. Es ist kein Fehler (ein
Verrechnungskonto kann Depotabrufe mitführen, ohne je einen Bestand zu haben), aber eine
Auskunft, die dastehen muss.

**Zwei Bankangaben kamen aus einer zweiten Quelle nie an.** Der SEPA-Verwendungszweckcode
und der Empfänger hinter einem Zahlungsdienstleister standen im Datenmodell und im
Schreibweg — nur die Liste, die entscheidet, ob überhaupt geschrieben wird, führte sie
nicht. Eine Zeile aus einem Dateiimport, die später per Bankabruf wiedererkannt wurde,
blieb ohne beide.

**Eine nachgezogene Vertragsregel bekam die Gläubiger-ID nicht mit.** Sie steht am Beleg,
und die Selbstheilung, die fehlende Regeln nachträgt, sah nur Verträge und Zahlungsregeln —
also trug jede so entstandene Regel allein ein Namensmerkmal, obwohl an den zugeordneten
Zahlungen der präzisere Schlüssel stand.

**Ein vorgemerkter Eintrag ohne Datum kippte den Abruf.** Manche Institute melden ihre
Vormerkungen ganz ohne Datum — kein Buchungstag, keine Wertstellung, keines an der Zahlung
dahinter. Das ist kein Fehler, sondern eine Vormerkung ohne Termin.

**Eine IBAN im nationalen Kontofeld wird als solche erkannt.** Manche Banken senden sie
dort statt der Kontonummer und nennen sie nie im dafür vorgesehenen Feld.

**Ein Datum mit Zeitzonenangabe wird als der Kalendertag gelesen, den es nennt** — nicht
als der davor.

**Die Konsole ist wieder ruhig.** Zwei Bausteine mischten Kurz- und Langform derselben
CSS-Eigenschaft; beim Wechsel einer Variante meldete React das bei jedem Neuzeichnen, und
die Meldung deckte alles andere zu.

### Innen

**Vier Migrationen** (67–70): die neuen Bankangaben, die Zahlungen hinter einer
Sammelbuchung als JSON-Textspalte, und die Tabelle für Vormerkungen. Geprüft nicht nur
gegen eine frische Datenbank, sondern über eine Kopie eines echten Bestands — mit
eingeschalteten Fremdschlüsseln, was der Testlauf gegen die In-Memory-Datenbank nicht
leisten kann.

**Der Bestandsexport steht auf Fassung 4** und nimmt mit, was eine Aussage über die Zahlung
trägt — die Sammelposten eingeschlossen: ohne sie stünde dort ein Betrag ohne jeden
Empfänger, und wer die Datei auswertet, hielte das für eine Lücke in den Daten.

**Das Werkzeug zum Lesen des verschlüsselten Bestands** behandelt eine leere Codedatei jetzt
wie eine fehlende. Vorher rutschte sie am hilfreichen Zweig vorbei und meldete „ergibt
keinen Schlüssel" — was nach einem falschen Code klingt statt nach einem fehlenden.

**Vier Funde aus dem Arbeiten** stehen jetzt in der Doku statt nur im Gedächtnis: dass ein
Patch in den Abhängigkeiten die laufende App nicht erreicht, dass Abhängigkeiten keinem
Branch gehören, dass ein Abrufbefund in das eine und nicht in das andere Feld gehört, und
dass die Sprachversion neuere Array-Methoden nicht kennt.

## [0.26.0] — 2026-09-04

Die Runde, in der die App aufs Telefon geht — und in der das Zurücklegen aufhört, ein
Gegenstand zu sein. Dazu ein Vertrag, den man mit sich selbst schliesst, eine Übersicht,
die nur noch über das rechnet, worüber man verfügen kann, und eine Warnung, bevor ein
Konto ins Minus läuft.

### Neu

**Die App läuft auf einem Handy.** Die Oberfläche ist auf schmal ausgelegt und wird nach
oben breiter, nicht umgekehrt. Die Seitenleiste liegt unter 700 px als **Schublade** links
ausserhalb des Bildes; eine Kopfleiste mit Griff holt sie herein und nennt daneben den
Bereich, in dem man steht. Drei Wege schliessen sie wieder: ein gewählter Bereich, Escape,
und der Knopf in der Schublade selbst.

**Tabellen werden schmal zu zwei Spalten** — links der Bezeichner mit den verschobenen
Werten gedämpft darunter, rechts die eine Zahl. Es bleibt eine Tabelle und wird keine
Kartenliste: die Zahl steht in jeder Zeile an derselben Stelle, und die Spaltenköpfe bleiben
stehen, damit auch die Sortierung bleibt. Vorher sah man auf einem Telefon die ersten
Spalten und musste seitwärts schieben, um an den Betrag zu kommen.

**Dialoge füllen schmal den Bildschirm, und „Speichern" bleibt sichtbar.** Sie sind dort in
drei Teile geteilt, von denen nur der mittlere scrollt. Vorher lag der Knopf unter dem
Bildrand, ohne dass man es sieht — ein Dialog ist ein eigener Scrollbereich, der Rest der
Seite steht still.

**Das Fenster darf schmal werden.** Die Mindestbreite war 920 px und lag damit oberhalb der
Schwelle, ab der die Schublade greift: die schmale Form liess sich in der App gar nicht
ansehen. Sie ist jetzt 360.

**Aus dem Inventar werden Rücklagen.** Der Gegenstand war zu eng gefasst — man legt auch
für einen Urlaub zurück, und der hat weder Wiederbeschaffungswert noch Nutzungsdauer; in
der alten Maske musste man dafür Zahlen erfinden. Es gibt jetzt **zwei Formen**, von denen
genau eine ausgefüllt wird: mit **Ziel und Frist** (die Rate rechnet sich, der Soll-Stand
ist gedeckelt, es gibt einen Fortschritt — und nach dem Ausbuchen fängt sie von vorn an)
oder mit **freier Rate** (kein Ziel, kein Deckel, und nach dem Ausbuchen ist sie erledigt).
Die Form entscheidet damit, was nach dem Ausbuchen passiert: was einmal ersetzt werden
musste, muss es wieder — der Urlaub war einmal.

**Umbuchungsverträge — ein Vertrag mit sich selbst.** „Jeden Monat 300 aufs
Tagesgeldkonto" steht als Plan im Monatsausblick **und** wird an den gebuchten Zeilen
wiedererkannt. Erkannt wird er am **Weg**, nicht am Empfänger: bei einer Zahlung zwischen
zwei eigenen Konten steht dort je nach Bank die eigene IBAN, der eigene Name oder nichts,
und aus dem Verwendungszweck etwas zu raten hiesse, sich auf einen Text zu verlassen, den
niemand füllen muss. Geprüft wird stattdessen strukturell: gleicher Weg, Charakter
Umschichtung, abgehendes Bein. Der Betrag entscheidet dabei nicht über die Passung, sondern
nur darüber, welche Regel es ist, wenn mehrere denselben Weg beschreiben — wer seine
Sparrate erhöht und die Regel nicht nachzieht, soll eine erkannte Umbuchung mit Abweichung
sehen statt einer Zeile, die als „offen" dasteht.

**Eine Warnung, bevor ein Konto ins Minus läuft.** Die Übersicht führt mit der Karte
*Da ist etwas zu tun*, und sie erscheint nur, wenn etwas anliegt — eine dauerhafte Zeile
„alles in Ordnung" wäre nach zwei Wochen unsichtbar, und dann fiele auch die Warnung nicht
mehr auf. Gerechnet werden **zwei Linien**: die feste aus datierten Verpflichtungen (ein
sicheres Minus, daran ändert Sparsamkeit nichts) und die erwartete, die den Budgetrest
gleichmässig über die Tage verteilt. Nur die feste warnte zu spät, nur die erwartete zu oft.

**Die Karte „Was da ist"** zeigt die realen Stände je Kontoklasse, über alle Konten — nach
Klasse und nicht nach Gruppe, weil jedes Konto genau eine Klasse hat und die Summen sich
damit zum Ganzen addieren.

**Seltene grosse Ausgaben bekommen einen aufbauenden Budgetvorschlag.** Eine Kategorie, in
der zweimal im Jahr etwas Grosses passiert, fiel aus der Vorschlagskarte bisher ganz
heraus. Dieselbe Schwelle trennt jetzt die beiden Arten, statt die eine zu verschlucken: ab
sechs belegten Monaten monatlich über den Median, darunter aufbauend über den Durchschnitt
aller beobachteten Monate.

**Das Training misst etwas, woraus sich etwas ablesen lässt.** Neben der Genauigkeit steht
jetzt die **Vergleichslinie** — was das dümmste denkbare Modell träfe, immer die häufigste
Kategorie — und daneben der **Vorsprung**. Eine Trefferquote allein ist keine Aussage: in
einem Haushalt, in dem eine Kategorie ein Viertel aller Zahlungen ausmacht, trifft blindes
Raten schon ein Viertel. Und aus der Verwechslungsstatistik führt ein Klick in die
einzelnen Zeilen — die Zahl sagt, wo es klemmt, erst die Zeilen sagen, warum.

### Geändert

**Die Übersicht rechnet über die verfügbaren Konten.** Vorher filterte sie nach gar keinem:
in „so stehe ich gerade da" stand damit auch, was auf Rücklagen- und Vorsorgekonten
passierte. Was dort liegt, ist zurückgelegt und steht für den Monat nicht zur Verfügung.
Gefiltert wird auf allen Seiten mit derselben Liste — Buchungen, Zahlungsregeln, Budgets.
**Der Preis ist eine Aussage, die man kennen muss:** dasselbe Budget kann in der Übersicht
einen kleineren Verbrauch zeigen als im Bereich Budgets. Der Untertitel sagt es mit.

**Die Rücklagen haben in den Monatskarten keine eigene Zeile mehr.** Sie stand dort als
kalkulatorische Monatsrate; seit sich Rücklagen über einen Umbuchungsvertrag planen lassen,
steht dasselbe Zurücklegen schon als geplante Umschichtung in „Sparen & Vorsorge" — beides
nebeneinander zählte es zweimal. Die Rechnung selbst gibt es weiter, im Bereich Rücklagen
als *Bedarf* neben Plan und Ist.

**Die Budgetvorschläge stehen unter der Liste.** Sie sind kein Einstieg, sondern ein
Nachtrag: wer den Bereich öffnet, will sehen, was er sich vorgenommen hat.

**Ein Datum steht in der Schreibweise des Nutzers.** Es wurde an neun Stellen in vier
Varianten formatiert, alle mit fest eingebauter deutscher Reihenfolge — in einer englischen
Oberfläche stand damit `28.09.2026`, wo `9/28/2026` hingehört. An fünf weiteren Stellen
stand das rohe Datum aus der Datenbank auf dem Bildschirm.

**Schmal steht der Bereichsname nur noch einmal.** Die Kopfleiste nennt ihn und bleibt beim
Scrollen stehen; die Überschrift darunter ist für Augen entfernt und für Vorlesehilfen da.

**Ein Text neben einer Zahl hat jetzt einen Rang.** Was die Zahl EINSCHRÄNKT, bleibt auf
jeder Breite offen stehen; was sie ERKLÄRT, darf schmal hinter eine ausgeschriebene Frage
einklappen; was nur NACHERZÄHLT, was man ohnehin sieht, fällt ganz weg — so wie der
Untertitel des Kontenbereichs. Unter der Warnkarte standen beide ersten Ränge bis dahin in
einem Absatz: jedes Wegräumen der Erklärung hätte die Einschränkung mitgenommen, und die
leere Karte liest sich danach als Freigabe.

**Der Release-Text erklärt nicht mehr, wie man Gatekeeper aushebelt.** Der Zustand wird
weiterhin benannt — was macOS melden wird und dass ein frischer Download deshalb kein
empfohlener Weg ist. Die Anleitung dazu wiegt weniger als das, was eine öffentliche Seite
einübt: „Quarantäne-Merkmal abräumen, wenn eine App als beschädigt gemeldet wird" ist als
Gewohnheit genau der Griff, mit dem sich jemand das nächste Mal etwas anderes einfängt.

### Behoben

- **Der Löschen-Knopf bei den Verträgen fasste ins Leere.** Er warf beim Klick und sah
  deshalb aus wie einer ohne Wirkung. Die Ursache lag tiefer: die Spaltendefinitionen der
  Tabellen waren für den Typecheck blind, jede Spalte in jeder Tabelle der App.
- **Ein Budget ohne Startdatum nahm den ganzen Bereich mit** — statt einer Zeile, die sich
  nicht öffnen lässt, blieb der Bereich leer.
- **Die Budgets im Spielstand liessen sich nicht bearbeiten.**
- **Pfade auf Windows:** ein URL-Pfad wurde als Dateipfad benutzt, und dort steht der
  Laufwerksbuchstabe hinter einem Schrägstrich.

### Innen

- **`npm run vorschau`** zeigt die App im Browser und im Netz — mit Attrappe der
  Tauri-Naht und dem Spielstand im Speicher. Ohne sie war die schmale Form auf einem echten
  Telefon nicht anzusehen: ohne Shell rendert die App eine weisse Seite.
- **`useSchmal`** ist die einzige Layout-Frage, die in JavaScript gestellt wird. Die Regel
  bleibt CSS, solange sich nur das Aussehen ändert; hier ändert sich das Markup, und Zellen
  zusammenzulegen kann CSS nicht.
- **`useDatum()`** neben `useGeld()` und `useProzent()` — dieselbe Regel, derselbe Ort.
- **Die Spaltendefinitionen der Tabellen tragen jetzt ihren Zeilentyp** (`DataColumn<T>`).
  15 von 16 Dateien blieben dabei unverändert: TypeScript leitet den Typ aus den Zeilen ab.

## [0.25.0] — 2026-08-30

Die Runde, in der der Import aufhört, im Verborgenen zu entscheiden. Was aus einer Datei
wird, steht jetzt vorher da — welche Konten mitkommen, unter welcher Kategorie die fremden
Namen ankommen, was aus einer Zeile wird. Daneben bekommt die Kategorie-Erkennung eine
Werkbank statt zweier halber Listen, und es gibt zwei Exporte mit zwei verschiedenen
Zusicherungen.

### Neu

**Welche Konten mitkommen, entscheidet man an der Kontenauswahl.** Eine Importdatei trägt
alle Konten, die die Quelle führt; bisher kam alles oder nichts. Jede Quellzeile hat jetzt
ein Kästchen — zwei Fragen, zwei Bedienteile: die Klappliste beantwortet „welches Konto",
das Kästchen „überhaupt". Die Abwahl greift überall, nicht erst beim Schreiben: Vorschau,
Zuordnungskarte und Übernahme rechnen mit derselben Menge, und ein abgewähltes Konto wird
gar nicht erst angelegt. Die Zeile bleibt dabei stehen und wird nur blass — sie zu
verstecken nähme den Weg zurück und liesse die Datei kleiner aussehen, als sie ist.

**Die Kategorien der Datei stehen da, bevor übernommen wird.** Die Übersetzung des Adapters
entschied unsichtbar mit, unter welcher Kategorie hunderte Zeilen ankommen; ein Ziel, das
dieser Bestand nicht kennt, fiel wortlos ans Modell zurück — ein Fehlschlag ohne
Fehlermeldung. Zwischen Kontenzuordnung und Vorschau steht jetzt eine Karte mit den fremden
Namen **dieser** Datei, wie oft sie vorkommen, worauf sie hinauslaufen, und einem Klick, um
es zu ändern. Und die Vorschau zeigt, was aus einer Zeile **wird**, nicht nur, was die Datei
sagte.

**Mehrere Zeilen auf einmal — in der Inbox.** Denselben Weg, den der Kontoauszug seit
längerem hat, gibt es jetzt vor dem Verbuchen: ein Schalter, Kästchen an den Zeilen, eine
Leiste mit Kategorie und Weglegen. Der Ort ist die Entscheidung — im Auszug sind es
Buchungen, die Salden bewegt haben, hier sind es Entwürfe, die noch keine sind. Umbuchungen
bleiben aussen vor, und die Zahl steht vor der Aktion in der Leiste; Alles-Markieren meint
die Treffer, nicht die Seite.

**Ein Wortbestand statt dreier Listen an zwei Orten.** Der Trainingsbereich zeigte die
häufigsten Merkmale auf einer Karte und die Ausschlussliste auf einer anderen — wer ein Wort
abwählte, sah es hier verschwinden und musste es dort wiederfinden, ohne die Zahlen, an
denen die Entscheidung gerade hing. Jetzt steht jedes Wort genau einmal in einer Liste, mit
seinem Zustand, durchsuchbar und filterbar. Dazu zwei neue Masszahlen, weil die vorhandene
Trennschärfe das Seltene überschätzt: **Deckung** (der Anteil aller Beispiele) und
**Trennkraft** (wie viel Unsicherheit über die Kategorie ein Wort wegräumt).

**Jede Kategorie zeigt ihre Wörter.** Eine Wolke je Kategorie, Schriftgrösse nach Gewicht,
gelesen aus dem Modell selbst — bei einem linearen Modell ist das keine nachgebaute
Erklärung, sondern die Rechnung. Zentriert über die Kategorien, sonst stünde ein Wort wie
„kartenzahlung" in jeder Wolke gross da: Kennzeichen von allem, also von nichts. Ohne
trainiertes Modell gibt es die Wolken nicht — eine aus blossen Häufigkeiten sähe aus wie
eine Auskunft über die Erkennung und wäre keine.

**Die mitgelieferte Grundausstattung tritt zurück.** Über hundert Stoppwörter, die niemand
gesetzt hat, füllten jede Seite und schoben die eigenen Entscheidungen nach hinten. Sie sind
ausgeblendet, ausser sie kommen in den eigenen Daten vor; ein Kästchen holt den Rest dazu.
Dazu ein Weg zurück, der anlegt was fehlt, ohne eigene Einträge anzufassen — ohne ihn war
das Löschen eines mitgelieferten Wortes endgültig.

**Zwei Exporte, zwei Zusicherungen** (Einstellungen → Export, hinter dem
Experimente-Schalter). Die **Konfiguration** sagt, wie der Haushalt ordnet — Kategorien mit
Baum und Charakter —, und darf deshalb weitergegeben werden. Der **Bestand** sagt, was in
ihm passiert ist — Buchungen samt Bankzeile, Konten, Verträge, Personen — und ist ein
Kontoauszug. Zwei Dateien mit zwei Namen, denn der Dateiname ist die einzige Stelle, an der
man einer Exportdatei ihre Zusicherung von aussen ansieht. Beide Seiten stehen als
ausführbare Zusicherung da: der eine Test prüft, dass in der einen kein Feld eine Buchung
beschreibt, der andere, dass in der anderen genau das drinsteht.

**Eine Kategorienliste statt zweier.** Der Spielstand führte seine eigene und nannte
dieselben Dinge anders als die Vorlage; wer nach einem Seed „Standardkategorien laden"
drückte, bekam die Hälfte ein zweites Mal. Jetzt gibt es eine Liste — der aufgeräumte Stand,
mit einer dritten Ebene, die die Vorlage bisher nicht konnte.

**Was die Quelle einsortiert hat, wird wieder benutzt — beim Adapter.** Die Übersetzung
fremder Unterkategorien in unsere gab es schon einmal; sie lag damals in der zentralen
Vorschlagskette, und damit trug die Anwendungsschicht das Vokabular einer Quelle. Jetzt
bringt jeder Importeur seine eigene mit, und die Kette entscheidet nur noch über den Rang:
hinter dem Vertrag, vor dem Modell.

### Geändert

**Die Kategorie-Festlegung fällt weg.** „Immer bei diesem Empfänger" war eine eigene Ebene
über der Erkennung. Sie war kein Schutz — eine Handkorrektur ist über die Herkunft ohnehin
sicher —, sondern eine Verallgemeinerung: sie trug eine Korrektur auf künftige Zahlungen
desselben Empfängers. Genau das soll das Modell leisten, über alle Merkmale statt über den
Empfänger allein. Die Kette hat jetzt drei Stufen: Umbuchung → Vertrag → Modell. Was daran
hängt, steht im Code: eine Korrektur wirkt erst nach dem nächsten Training auf ähnliche
Zahlungen.

**Vorzeichen und Gläubiger-ID sind keine Merkmalsquellen mehr.** Beide waren in einer Liste
von Wörtern ein Fremdkörper — ein „+" ist kein Wort, eine Gläubiger-ID ist ein Bezeichner —
und standen dort als Zeilen, die niemand beurteilen konnte. Die Extraktion liest damit nur
noch Text.

**Der Spielstand trägt Trainingsmaterial.** Die Alltagszahlungen hatten keinen Beleg, nur
eine Notiz — im Trainingsmaterial fielen sie damit unter „ohne Text". Sie laufen jetzt über
einen Helfer, der einen Beleg anlegt, der Zeitraum ist länger, und die Empfängernamen
streuen über Bereiche hinweg. Ohne streuende Wörter trägt jedes Wort seine Kategorie
eindeutig, und dann sehen Trennschärfe und Trennkraft überall gleich gut aus.

**Prozent wird formatiert wie Geld — an einer Stelle.** Sieben Anzeigen, vier Varianten;
zwei davon nicht nur uneinheitlich, sondern falsch, weil `toFixed` die Locale nicht kennt
und die Depot-Anteile im Deutschen mit Punkt dastanden.

### Behoben

**Eine Umbuchung ohne Gegenbuchung gibt es nicht.** Ein Umbuchungs-Bein ohne gefundenes
Gegenstück wurde als einseitige Umschichtung gebucht — und eine Umschichtung zählt in kein
Budget und in keine Ausgabe. Das Geld war weg, der Bestand sah es nicht; ausgerechnet der
Fall, in dem etwas nach draussen fliesst, war der unsichtbare. Jetzt entscheidet die
Richtung, die Kategorie bleibt leer, und die Zeile wartet in der Inbox. Eine Migration zieht
den Altbestand nach: halbe Umschichtungen bekommen ihre Richtung zurück, die Zeilen bleiben
stehen — die Zahlung hat stattgefunden, was fällt, ist die Behauptung, sie sei eine
Verschiebung gewesen.

**Die Kategorie entscheidet nicht mehr über die Sichtbarkeit.** Der zweite Erkennungsweg für
Umbuchungen las „Umschichtung ohne Kategorie" — wer einer Umschichtung eine Kategorie gab,
machte sie damit zur Ausgabe, wer sie wegnahm, liess sie verschwinden. Übrig bleibt die
Fachlichkeit selbst: eine Umbuchung ist ein Transfer zwischen zwei erfassten Konten,
erkennbar an der Verknüpfung.

**Der Kategorienbaum zeigt alle Ebenen, nicht zwei.** Gezeichnet wurden Wurzeln und deren
direkte Kinder; ein Enkel fiel durch beide Raster und lag damit in der Datenbank, ohne dass
man ihn sehen, bearbeiten oder löschen konnte — während die Maske sein Elternteil weiter zur
Auswahl anbot. Der Kern kannte diese Grenze nie, sie sass allein in der Schleife, die den
Baum zeichnet.

**Ein Vertipper beim Passphrasenwechsel sperrt nicht mehr aus.** Der Wechsel hatte nur zwei
Felder, alt und neu. Wer sich in der neuen vertippt, merkt davon nichts — der Wechsel
gelingt, und auffallen würde es beim nächsten Entsperren. Geprüft wird jetzt gegen ein
Wiederholungsfeld, und zwar vor dem Aufruf: ein Wechsel, der durchläuft und danach meldet,
hat die Hülle schon geschrieben.

**Der Seed räumt den Zugang mit ab.** Ein frisch geschriebener Spielstand war nicht zu
öffnen: die alte Schlüsselhülle blieb liegen, die App verlangte eine Passphrase und setzte
den alten Schlüssel auf eine Klartext-Datei. Die Meldung sah nach kaputtem Bestand aus statt
nach falschem Schlüssel.

**Ein Knopf steht neben dem Feld, nicht darunter.** Unter einem einzelnen Feld liest er sich
als Abschluss eines Formulars, obwohl er nichts abschickt; daneben liest er sich als das,
was er ist — eine zweite Möglichkeit an derselben Stelle.

**`bestandslesen` übersetzt wieder.** Der Sprung auf sqlx 0.9 hat das Werkzeug ausgelassen,
und gemerkt hat es niemand: `cargo build --lib`, die Rust-Tests und die CI sehen allesamt an
`src/bin/` vorbei.

### Innen

**Der Wert-Abgleich fällt weg.** Der Wächter las den echten Bestand zur Laufzeit und suchte
dessen Werte im Arbeitsbaum — seit der Bestand verschlüsselt ist, kam er dafür nur noch über
den Datenschlüssel im Klartext neben der Datenbank. Ein Wächter, der einen Generalschlüssel
verlangt, nimmt der Verschlüsselung genau das, wofür sie gebaut wurde; und fehlte die Datei,
war jeder Push blockiert — still, denn ein Push, der nicht stattfindet, sieht aus wie ein Tag
ohne Push. Was ungeprüft bleibt, steht jetzt ausdrücklich da statt in einer Fussnote.

**Dependabot schlägt nach `develop` vor, nicht nach `main`.** Ohne Angabe nimmt es den
Standardbranch — hier den einzigen, auf dem nicht gearbeitet wird. Der Hook, der das
abfinge, sitzt auf einer Maschine, und ein Merge auf GitHub passiert dort nicht.

**Abhängigkeiten gehoben:** rand 0.10, sqlx 0.9, tauri-action 1.0.0, checkout und
setup-node auf v7, dazu acht kleine Hebungen auf beiden Seiten. Drei davon brauchten
Nacharbeit im Code — ein Rust-Vorschlag ist in dieser CI grün, ohne dass je ein Compiler auf
ihn gesehen hat.

## [0.24.0] — 2026-08-28

Dieselbe App auf drei Plattformen. Am Programm ändert sich nichts — nur daran, wer es
starten kann.

### Neu

**Linux und Windows.** Der Release-Workflow baut eine Matrix statt eines Jobs: macOS liefert
App und DMG, Linux ein AppImage, Windows einen NSIS-Installer. Cross-Compile gibt es bei
Tauri nicht, jede Plattform braucht ihren eigenen Bauplatz.

**Linux bekommt bewusst nur das AppImage.** Ein `.deb` kann sich nicht selbst austauschen —
der Updater könnte es nie ersetzen, und es läge im Release als Weg, der keiner ist.

**Der Release-Text sagt bei jeder Plattform, was einen erwartet:** Gatekeeper auf macOS,
SmartScreen auf Windows, nichts auf Linux. Und dass ein bereits installierter Moneymanager
das alles nicht braucht — der Updater prüft seine eigene Signatur, und die ist von beidem
unabhängig.

### Behoben

**Ein fehlendes Signierungs-Secret brach den Release-Build ab**, nachdem er sechseinhalb
Minuten durchgelaufen war. In einem `env`-Block wird ein fehlendes Secret zum leeren String,
und die Variable ist damit gesetzt; die Signierung prüft „ist gesetzt", nicht „hat Inhalt",
und versuchte den Import eines Zertifikats, das es nicht gibt.

### Geändert

**Aus dem Türsteher ist eine Weiche geworden.** Er brach den Release ab, wenn die
Apple-Secrets fehlten, und begründete das ausdrücklich damit, dass der lokale Bauweg offen
bleibe. Der ist zu — ausgeliefert wird über GitHub. Damit blockierte er nicht mehr das
Riskante, sondern das Einzige. Was von ihm bleibt, ist der wertvollere Teil: der Release-Text
sagt die Wahrheit über den Signierungsstand, statt sie zu behaupten.

## [0.23.0] — 2026-08-28

Die Runde, in der die App aufhört, ihre Daten offen liegen zu lassen. Der Bestand ist
verschlüsselt, die Dateien gehören nur noch dem Nutzer, und der einzige Netzzugriff, der
ungefragt lief, ist weg. Dazu ein Kontoauszug, der die Frage beantwortet, die man ihm
wirklich stellt — und Löschen, das vorher fragt.

### Neu

**Der Datenbestand liegt verschlüsselt.** Beim ersten Start wird der Zugang eingerichtet,
und zwar ohne Ausweg: kein „später", kein „ohne Verschlüsselung". Wer beim ersten Start
unter Zeitdruck steht, klickt genau das weg und legt dann für immer offen ab, ohne es je
wieder zu bemerken. Ein vorhandener Bestand wird dabei überführt — gesichert, daneben neu
geschrieben, nachgewiesen, erst dann die alte Fassung weggeworfen.

**Die Passphrase ist nicht der Schlüssel, sie wickelt ihn ein.** Ein gewürfelter
Datenschlüssel verschlüsselt die Datenbank und liegt selbst eingewickelt daneben. Der Umweg
kostet eine Datei und leistet zweierlei, was direkt nicht ginge: die Passphrase zu wechseln
dauert Sekunden statt einer Neuverschlüsselung, und ein **Wiederherstellungscode** ist
überhaupt erst möglich — er IST der Datenschlüssel in lesbarer Form. Er ist Pflicht, nicht
Komfort: eine vergessene Passphrase nimmt auch alle Sicherungen mit.

**Eine Zeitsperre** (Einstellungen → Verschlüsselung, Vorgabe 15 Minuten, abschaltbar) deckt
den Fall ab, den weder Dateirechte noch Verschlüsselung erreichen: jemand setzt sich an den
entsperrten Rechner.

**Die App sichert sich selbst, gestaffelt.** Beim Start, vor den Migrationen — der Fall, für
den es Sicherungen gibt, ist eine Schemaänderung, die schiefgeht; danach zu sichern hiesse,
den kaputten Stand zu sichern. Sieben tägliche, vier wöchentliche, drei monatliche, je zwei
quartalsweise und halbjährliche — und **jährliche ohne Ende**. Solange die Bank die Umsätze
noch führt, ist ein Verlust ärgerlich und behebbar. Genau das hört auf; ab dann wäre eine
weggeworfene Jahressicherung nicht ein verlorener Wiederherstellungspunkt, sondern ein
verlorenes Jahr.

**„Was noch kommt" steht jetzt in der Übersicht**, über alle Konten hinweg, mit Kontospalte,
Kontofilter und wählbarem Zeitraum. Im Kontoauszug stand die Vorschau je Konto einzeln — die
Frage, die man aber wirklich stellt, ist nicht die eines Kontos, und wer sie dort beantwortet
bekam, musste vier Konten nacheinander aufmachen und im Kopf zusammenzählen.

**Eine Vertragszahlung ist in den Listen als solche zu erkennen** — mit dem Anbieternamen,
nicht bloss einem Ja/Nein. Dass es ein Vertrag ist, sieht man an der Markierung ohnehin;
welcher, war die Auskunft, für die man vorher jede Zeile öffnen musste.

**Der Verlauf einer Buchung ist zu sehen und zurückzunehmen.** Das Änderungsprotokoll lief
seit seiner Einführung mit, ohne dass es jemand zu Gesicht bekam. Es steht jetzt im
Buchungsdialog: die Einträge, der Unterschied zum Stand bei der Entstehung, und ein Weg
zurück. Ein Umbuchungs-Bein bleibt bewusst aussen vor — dafür gibt es „Paarung lösen", einen
Weg, der beide Seiten anfasst.

**Ein Auszug prüft sich selbst.** Beim Bankabruf wird geprüft, ob Schlussbestand minus
Anfangsbestand der Summe der Umsätze entspricht. Stimmt es nicht, fehlt eine Zeile — und das
soll man erfahren, bevor der Saldo auffällt. Die Warnungen des Bankabrufs wurden dabei
bislang vollständig verworfen; nur der Dateiimport zeigte welche.

**Die Vertragserkennung ist flexibler:** ein drittes Merkmal auf den Verwendungszweck (für
Zahlungen an Privatpersonen, wo im Empfängerfeld ein Name steht, der über den Vertrag nichts
sagt), und ein Vorschlag für die Betragsspanne dort, wo genau sie die Zeilen wegfiltert.

### Behoben

**Der Depot-Verlauf zeigte wieder nur einen Stand**, obwohl mehrere abgerufen waren. Das
Auswertungsfenster endete am Monatsersten statt am Monatsletzten, und alles danach fiel
heraus.

**Eine gelöschte Buchung lässt keine halbe Umbuchung mehr zurück.** Im Sammelmodus und beim
Dublettenvergleich wurde nur das markierte Bein entfernt; das Gegenbein blieb mit einem
Verweis auf ein Paar stehen, das es nicht mehr gab, und sah von aussen aus wie jede andere
Umschichtung. Beide Wege behandeln ein Paar jetzt als Einheit — so wie der Einzeldialog es
seit jeher tat.

**Der Hinweis „Namen als Empfänger aufnehmen" stand bei jedem Vertrag**, auch wenn der Name
längst als Muster hinterlegt war: verglichen wurde auf Gleichheit statt auf Abdeckung.

**Ein neu gebautes Erkennungsmerkmal wäre beim Laden stillschweigend verschwunden** — der
Leser zählte die zulässigen Arten selbst auf, und was nicht in seiner Liste stand, fiel ohne
Fehlermeldung weg.

**Das Änderungsprotokoll filterte verschachtelte Felder mit.** Dass die Aufteilungen es
überlebten, war Zufall, weil ihre drei Felder zufällig wie Spalten der Buchung heissen.

### Geändert

**Kein Löschen mehr ohne Rückfrage** — an allen Wegen, an denen bis dahin ein Klick sofort
etwas entfernte. Und die Rückfrage sagt, was mitgeht: „Wirklich löschen?" ist eine
Verzögerung und keine Information.

**Der Datenbankzugang läuft über eigene Kommandos** statt über das SQL-Plugin. Der Grund ist
`PRAGMA key`: es gilt pro Verbindung, und über den Pool des Plugins erwischte es eine
beliebige. Nebengewinn: `sql:allow-execute` ist aus den Berechtigungen gefallen.

**Die Datenbankdateien gehören nur noch dem Nutzer**, unter dem die App läuft. Vorher
entstanden sie mit Leserechten für jeden Account des Rechners.

**Die Schrift liegt im Bündel.** Sie kam über einen Schriften-Dienst — ein Netzzugriff bei
jedem Start, bei dem der Betreiber IP und Zeitpunkt sah. Damit stimmt jetzt auch die
Zusicherung, dass die Update-Prüfung der einzige ungefragte Weg nach draussen ist.

**Vier Wächter in der Lieferkette:** bekannte Lücken auf beiden Seiten (npm und Rust), die
Herkunft der Pakete, und was beim Installieren ungefragt ausgeführt wird. Der letzte ist der
wichtigste — eine Lücke im Code muss erst erreicht werden, ein Install-Skript läuft von
selbst.

**Kein unsigniertes öffentliches Release mehr.** Der Release-Workflow bricht ab, wenn die
Signierungs-Secrets fehlen, statt klaglos ein Bundle zu bauen, das macOS beim Empfänger als
„beschädigt" meldet. Ein Zertifikat kann man nachreichen; ein Release, das draussen ist,
nicht mehr. Der lokale Weg (`npm run installieren`) ist davon unberührt.

## [0.22.0] — 2026-08-25

Eine Runde über die Kanten, die man erst beim täglichen Gebrauch bemerkt: Dialoge, die sich
hinter anderen Dialogen versteckten, Listen ohne erkennbaren Weg weiter, und eine Funktion,
die Zahlungen erfand, die niemand belegt hatte.

### Behoben

**Auswahllisten und Kalender klappen nicht mehr hinter dem Dialog auf, aus dem sie kommen.**
Sie hängen per Portal am Dokument und trugen von sich aus keine Ebene; ein Dialog trug eine
und gewann damit gegen sie, egal wie weit hinten sie standen. Der Wert sitzt jetzt an der
Stelle, die ihn überhaupt annehmen kann.

**Der Buchungsdialog erscheint wieder über der Seite statt in der Tabellenzeile.** Seit die
Kategorie in der Auszugszeile wählbar ist, geht er dort auf — und stand eine Zeile auf
gedämpft (weil ihr Buchungstag noch vor uns liegt), erbte er das: durchscheinend, im Stapel
der Zeile, und der Scrim deckte nur die Tabelle. Alle drei Wirkungen sind mit einem Portal
weg.

**Escape schliesst nur noch den obersten Dialog.** Bei zwei offenen ging der auslösende
gleich mit.

**Die TAN-Rückfrage räumt sich selbst weg.** Bei einer Freigabe in der Banking-App tippt
niemand etwas ein — die Bank antwortet, und nur der Abruf erfährt wann. Der Hinweis blieb
bis zum Wegklicken stehen, obwohl längst weitergelaufen wurde.

**Die Aufteilung aufzuheben schliesst den Dialog nicht mehr.** Danach steht die Buchung ohne
Kategorie da, also genau in dem Zustand, in dem man als Nächstes eine vergibt.

**Umbuchen wird nur noch angeboten, wo es geht.** Auf einem Konto mit Bankverbindung bot der
Dialog eine Ausgangsseite an, auf der von Hand gar nicht gebucht werden darf, und fiel dann
still auf ein anderes Konto zurück.

**Eine aufgeteilte Buchung zeigt „aufgeteilt" statt eines Strichs.** Sie trägt keine
Kategorie, weil die Teile die Wahrheit sind — nicht, weil eine fehlt.

### Geändert

**Der Kontoauszug steht in zwei Karten nebeneinander:** gebucht links, geplant rechts, im
goldenen Schnitt zugunsten der Buchungen. Untereinander war die geplante Liste erst nach der
ganzen Buchungstabelle erreichbar, also bei einem Konto mit Historie nach zwei
Bildschirmhöhen — dabei beantwortet gerade sie die Frage „was kommt noch".

**Aus einer Auswertung führt der Klick in die Buchung.** Unter einem Budget und unter einer
Kategorie stehen einzelne Buchungen, und das ist die Stelle, an der eine falsch einsortierte
Zeile auffällt. Vorher musste man sie sich merken und im Kontoauszug wiederfinden.

**Im Kategorie-Picker wählen die Pfeiltasten und Enter übernimmt.** Vorher war die Suche
eine halbe Sache: drei Buchstaben getippt, den Treffer vor Augen — und dann zur Maus
greifen. Maus und Tastatur markieren dabei dieselbe Zeile; zwei Markierungen gleichzeitig
beantworteten dieselbe Frage zweimal verschieden.

**Der Buchungsdialog ist kürzer geworden.** Die Herkunft am Ende ist zugeklappt, bis jemand
danach fragt, und der Vertragsblock steht in einer Zeile statt in zweien — der Anbietername
stand dort zweimal.

**Aufklappbereiche haben einen Deckel:** zehn Zeilen über die volle Breite, fünf in einer
halben Karte, dann wird gescrollt. Ohne ihn schob ein einziger Klick alles darunter aus dem
Bild, auch die Zeile, von der man ausgegangen war.

**Alle Seiten dürfen breiter werden** (1280 statt 1040 Pixel). Der alte Deckel war die
klassische Lesebreite und hier am falschen Inhalt gemessen — diese App liest man nicht, man
sucht darin, und fast jeder Bereich führt mit einer Tabelle. Erklärtexte behalten ihre
Zeilenlänge.

**Tabellenfilter sind kleiner als Formularfelder.** Über einer Tabelle stehen sie neben ihr
und konkurrieren mit ihr um Aufmerksamkeit; die Filterleiste sah aus wie das Hauptereignis
der Karte, obwohl sie nur einstellt, was darunter zu sehen ist.

### Entfernt

**„Als bezahlt markieren" gibt es nicht mehr.** An jeder geplanten Zeile hing ein Kästchen,
und ein Klick legte daraus eine Ist-Buchung an. Damit stand im Konto eine Zahlung, die
niemand belegt hatte: die Bank kannte sie nicht, ein Beleg existierte nicht, und beim
nächsten Abruf kam die echte Zeile zusätzlich dazu. Eine Ist-Buchung entsteht jetzt nur noch
aus dem Abruf beziehungsweise Import oder von Hand — eine Hochrechnung ist kein dritter Weg.

## [0.21.0] — 2026-08-25

Die Runde, in der die Oberfläche aufhört, geliehen auszusehen: ein eigenes Zeichen im Dock,
eigene Bedienteile statt der Fenster des Betriebssystems, und Platz für den Inhalt, der
vorher an die Seitenleiste ging.

### Hinzugefügt

**Ein eigenes App-Icon.** Bis hierher startete die App mit dem mitgelieferten Tauri-Zeichen
— erkennbar als „irgendeine Tauri-App", nicht als diese. Das Motiv ist das, was die App
tut: drei Budgetrahmen, gleich hoch, verschieden weit gefüllt. Kein Balkendiagramm, bei dem
die Höhe alles sagt; hier sagt sie nichts ohne den Rahmen daneben, und genau das ist der
Unterschied zwischen „ausgegeben" und „ausgegeben von wieviel". Die SVG-Quelle liegt im
Repo, samt Rezept — sechzehn PNG ohne Vorlage wären eine Sackgasse.

**Auswahlfelder im Design der App.** Ein natives Auswahlfeld öffnet die Liste des
Betriebssystems: andere Schrift, andere Abstände, andere Farben, je Plattform anders. In
einer Oberfläche, in der alles andere aus denselben Tokens gebaut ist, ist das der sichtbare
Bruch. Dafür kommt mit Base UI die erste UI-Bibliothek ins Projekt — sie liefert
ausschliesslich die Mechanik, die man nicht nebenbei richtig schreibt (Tastaturbedienung
samt Tippsuche, ARIA zwischen Knopf und Liste, Fokusfalle), und kein Aussehen.

**Ein Datumsfeld, in das man auch tippen kann.** Der Kalender ist von Hand gebaut, weil die
Bibliothek keinen mitbringt — ein Grid mit Pfeiltasten ist die ungleich kleinere Aufgabe.
Es ist ausdrücklich eine EINGABE mit Kalenderknopf und kein blosser Knopf: wer ein Datum
kennt, tippt es schneller, als er es sucht. Gelesen wird tolerant (Punkte, Schrägstriche,
durchgetippte Ziffern), und ob der Tag oder der Monat vorn steht, entscheidet die Sprache
und keine Annahme.

### Geändert

**Das Fenster startet breiter, die Seitenleiste klappt zusammen.** 248 Pixel sind bei einem
breiten Fenster ein Viertel und bei einem schmalen ein Drittel; der Inhalt bekam den Rest,
und Text brach an Stellen um, an denen er nicht umbrechen musste. Wird es eng, zeigt die
Leiste nur noch ihre Icons — die es dafür überhaupt erst brauchte, denn zehn gleiche Punkte
untereinander sind keine Navigation.

**Der Prüfmarker im Auszug heisst „erledigt".** Er ist dort ein Knopf, und ein Knopf soll
seine Handlung nennen, nicht den Zustand, den er beendet. Am Kästchen im Detaildialog bleibt
es beim alten Wort — dessen Haken bedeutet das Gegenteil.

**Buchungen mit einem Buchungstag in der Zukunft sind gedämpft.** Manche Banken vergeben
für eine heute veranlasste Überweisung den Buchungstag von morgen und führen sie bereits im
Saldo. Solche Zeilen sind gebucht und keine Vorhersage, sie stehen also weiterhin oben —
sahen dort aber aus wie längst geschehen.

### Behoben

**Die Budgetzeile der Übersicht schiebt nichts mehr aus der Karte.** Sichtbar wurde es beim
aufbauenden Budget, weil dort zusätzlich die Aufrechnung steht; die Ursache lag daneben —
ein Flex-Kind schrumpft ohne `min-width: 0` nicht unter seinen Inhalt und drängt stattdessen
die rechte Spalte nach aussen. Jetzt weicht der Name zurück und sonst nichts.

**Der Aktualisierungsknopf überlebt die schmale Seitenleiste.** Beim Einklappen fällt die
Fusszeile weg, und der Knopf wäre stumm mitgegangen. Auskunft darf weichen, eine Handlung
nicht — ein Update, von dem niemand erfährt, ist keines.

### Abgesichert

**Der Rückfluss hat einen eigenen Prüfstand.** Eine Erstattung ist ein Aufwand mit positivem
Betrag: „Aufwand" sagt, wofür das Geld war, das Vorzeichen, wohin es floss. Der Fehler ist
dabei nie eine einzelne falsche Funktion, sondern immer derselbe Griff — jemand leitet das
Vorzeichen aus der Einordnung ab, statt das vorhandene zu nehmen —, und er wandert dorthin,
wo gerade kein Test steht. Jetzt laufen alle Rechenwege, die auf den Charakter verzweigen,
an einem Ort gegen denselben Fall.

## [0.20.0] — 2026-08-24

Die Runde, in der die App den Rechner wechselt: sie wird installiert statt gestartet, sie
holt sich ihre Nachfolgerin selbst — und die Entwicklung hört auf, mit echtem Geld zu
spielen.

### Hinzugefügt

**Selbstaktualisierung.** Beim Start prüft die App still nach. Liegt nichts bereit,
verändert sich nichts — kein Hinweis, kein Haken, kein Platzhalter; das ist der
überwiegende Fall, und in ihm soll die Oberfläche sich nicht bewegen. Liegt etwas bereit,
erscheint unten links in der Seitenleiste ein Knopf, neben Version und Stadium. Dort steht
schon, WELCHE Version läuft; „0.19.0" und „0.20.0 installieren" beantworten dieselbe Frage.
Ein Klick lädt, installiert und startet neu.

**Zwei Fehlerarten, zwei Antworten.** Ein Fehlschlag beim PRÜFEN ist kein Fehler: kein
Netz, Endpunkt weg, Antwort kaputt — in allen Fällen lautet die Antwort „nichts Neues".
Eine Updater-Fehlermeldung wäre Beunruhigung ohne Handlungsmöglichkeit für jemanden, der
gerade Ausgaben eintragen wollte. Beim EINSPIELEN dreht sich das um: dort hat jemand
geklickt und wartet, und ein stiller Fehlschlag hinterliesse einen Knopf, der nichts tut.

Die Prüfung ist der erste Netzzugriff, den die App **von sich aus** macht — bisher sprach
sie nur nach draussen, wenn jemand einen Bankabruf auslöste. Sie ist deshalb abschaltbar;
ohne Zutun ist sie an, denn ein Update, von dem niemand erfährt, ist keines.

**`npm run installieren`** baut die App und legt sie nach `/Applications`, samt dem
Handgriff, den man vergisst: das Quarantäne-Merkmal abräumen. Ohne ihn meldet macOS die
unsignierte App als „beschädigt", was sie nicht ist, und die Meldung zeigt in die falsche
Richtung.

**Ein Release-Workflow.** Ein Tag `v*` baut auf macOS, signiert und hängt Archiv, DMG und
Manifest an ein GitHub-Release — genau das Manifest, das der Updater anfragt. Typecheck
und Tests laufen davor: ein Release aus rotem Code wäre schlimmer als keines, denn es liegt
danach draussen und wird von installierten Apps eingespielt.

**Ein Spielstand für die Entwicklung** (`npm run seed`): vollständig migriert, mit
erfundenen Daten in jedem Bereich — Konten, Kategorien, Budgets samt Betragsreihe, mehrere
Monate Buchungen, Verträge, Inventar, ein Depotverlauf, Belege aus zwei Quellen in allen
vier Status, Zwillinge mit und ohne Freigabe, Zahlungsregeln. Sein Zufall ist gesät: derselbe
Aufruf erzeugt denselben Bestand, ein Screenshot von gestern zeigt dieselben Zahlen wie
einer von heute.

### Geändert

**Die Entwicklung läuft auf einer eigenen Datenbank.** Bisher zeigten `tauri dev` und ein
gebautes Bundle auf dieselbe Datei. Das ist die Grenze zwischen „kaputt" und „weg": im
Alpha-Stadium dürfen Migrationen ausdrücklich wegnehmen, und ein Versuch, der schiefgeht,
träfe sonst den einzigen Bestand, den es gibt. Getrennt wird am DATEINAMEN
(`moneymanager.db` gegen `moneymanager-dev.db`), entschieden an einer Stelle
(`adapters/persistence/datenbankdatei.ts`) — nicht über den Bundle-Identifier, denn der
bestimmt auch die Identität der installierten App: wer ihn anfasst, schickt sie in ein
neues, leeres Verzeichnis, und der echte Bestand sieht aus wie verschwunden.

**`scripts/bestandsmerkmale.mjs` ist jetzt versioniert.** Es war nie ignoriert, nur nie
committet — und lag damit ausschliesslich in einer Arbeitskopie. In jedem frischen Klon und
jedem Worktree fehlte es, und der `pre-push`-Wächter brach dort ab, statt zu prüfen. Der
Wert-Abgleich lief seit seiner Einführung an genau einer Stelle; ein Wächter, den nur eine
Maschine hat, schützt nur diese eine, und das Repo ist öffentlich.

**`vite-node` ist deklariert.** Es war nie eine Abhängigkeit, sondern wurde von npx
stillschweigend nachgeladen — was auch das schon dokumentierte
`scripts/migrationsprobe.mjs` betraf.

### Dokumentation

**Drei Abläufe** in `CLAUDE.md` — eine Änderung machen, eine Version ausliefern, wann der
Spielstand neu geschrieben wird — je mit dem Punkt, an dem man sonst das Falsche tut. Der
wichtigste ist kontraintuitiv: *nicht* reflexhaft nach jeder Migration neu seeden. Eine
Migration über einen bestehenden Spielstand laufen zu lassen ist die einzige Gelegenheit,
ihr beim Wandern zuzusehen; ein frischer Seed entsteht direkt im Zielschema und hat nie
migriert. Wer sofort neu seedet, tauscht den Test gegen sein Ergebnis.

Dazu die Fallen des Update-Wegs, alle gemessen und nicht vermutet: die Signatur-Variable
heisst `TAURI_SIGNING_PRIVATE_KEY` und nicht `…_PATH`; ein `http`-Endpunkt lässt die App
gar nicht erst starten (Tauri prüft das Schema beim Initialisieren des Plugins und panict);
`releases/latest/` überspringt Vorabversionen, weshalb „prerelease" bei einer Alpha den
Endpunkt tot macht.

## [0.19.0] — 2026-08-24

Die Runde, in der ein Budget eine Geschichte bekommt: was in einem bestimmten Monat galt,
was darin abfloss — und wie sich der Rahmen über die Zeit verändert hat.

### Hinzugefügt

**Der Verlauf je Budget.** Ein Klick auf eine Zeile der Budgetliste klappt daneben eine
Karte auf: zwölf Monate als Balken, je Monat hell, was verfügbar war, und massiv, was davon
abfloss. Ein Klick auf einen Balken — oder die Monatsauswahl darüber — zeigt darunter die
Buchungen genau dieses Monats. Die Karte liegt NEBEN der Liste, nicht darin; die Liste
steckt schon in einer.

Dahinter steht `core/budgets/budgetverlauf` mit `budgetFortschreibung`, `budgetMonatsstand`
und `verlaufsfenster`. Das ist keine zweite Rechnung neben `budgetStand`, sondern dessen
Zerlegung:

    verfuegbar − verbrauchtImMonat
      = (rahmenKumuliert − verbrauchtBisher) − (verbrauchtKumuliert − verbrauchtBisher)
      = rest

Der Rest bleibt also überall derselbe; was sich ändert, sind die beiden Zahlen daneben.
Genau das ist festgehalten — Monat für Monat, für beide Budgetarten, bei einem Start mitten
im Monat, bei einem Fenster, das erst mitten in der Historie beginnt, und über einen Wechsel
des Betrags hinweg.

**Monate vor der ersten Planung stehen trotzdem im Verlauf**, ohne Rahmen und ausdrücklich
als „kein Budget in diesem Monat". Was ausgegeben wurde, ist eine Tatsache; ohne Rahmen ist
es aber keine Überziehung und wird auch nicht als eine gezeichnet. Nur das aufbauende Budget
bleibt an seinem Start begrenzt — sein Verbrauch davor zählt auch für `budgetStand` nicht.

**`-- @wennSpalte x.y`** als Marker für Migrationen, eine Ebene unter `@wennTabelle`: das
Statement läuft nur, solange es die Spalte gibt. Ohne ihn scheitert der zweite Lauf einer
Migration, die eine später gedroppte Spalte liest, schon am Parser — SQLite prüft
Spaltennamen beim Parsen und nicht erst beim Ausführen.

### Geändert

**Der Betrag eines Budgets ist eine Reihe, kein Wert.** Bisher stand er als Spalte am
Budget, und wer ihn anhob, schrieb damit die Vergangenheit um: rückwirkend war jeder Monat
mit dem neuen Rahmen geplant, und wogegen damals gemessen wurde, war nicht mehr feststellbar.
Bei einem aufbauenden Budget rechnete es zusätzlich den ganzen Sockel neu, weil dessen
Rahmen Rate × Monate war.

`budget_betrag` hält jetzt je Budget die Beträge mit dem Monat, ab dem sie gelten. MONAT und
nicht Datum: ein Budget ist eine Monatsgrösse, ein Wechsel mitten im Monat müsste anteilig
gerechnet werden, und dafür gibt es keinen fachlichen Grund. Versioniert wird nur der
BETRAG — Art, Konto und Kategorie bleiben Eigenschaften des Budgets.

Der Kern fragt überall `betragImMonat` statt eines Feldes; vor der ersten Version ist der
Rahmen 0 und nicht der erste Betrag, denn da war nichts geplant. `budgetRahmen` summiert
beim Aufbauenden entsprechend über die Monate, statt zu multiplizieren.

Gespeichert wird ab dem laufenden Monat. Korrigieren und Rückdatieren gehen über die
Versionsliste im Dialog: jede Version einzeln änderbar und löschbar, nur die letzte nicht —
ein Budget ohne Betrag wäre eine Kategorie mit einem Etikett.

**Der Monat statt der Summe seit Start.** Ein aufbauendes Budget zeigte „Rest von Rahmen",
und der Rahmen war die Rate mal die Monate seit Start: der Betrag, der hineingegangen wäre,
hätte man nie etwas ausgegeben. Er wächst jeden Monat weiter und sagt über den laufenden
nichts. An seiner Stelle steht die Fortschreibung — Übertrag aus dem Vormonat, Rate dieses
Monats, Verbrauch dieses Monats. Das gilt in der Budgetliste („verfügbar", „verbraucht")
ebenso wie in der aufgeklappten Buchungsliste der Übersicht: zwei Zeitbegriffe in einer
Zeile wären genau der Widerspruch, an dem die Budgetrechnung hier schon einmal gescheitert
ist.

**Ein Wechsel des Rahmens ist im Verlauf zu sehen.** Der helle Balken springt am
Wechselmonat von selbst; dazu kommen eine Marke an der Stelle und der vorherige Betrag in
der Monatszeile, sonst liest sich die Stufe wie ein Rechenfehler.

**Die ganze Zeile öffnet den Verlauf**, nicht nur der Name. Die Spalte ist breiter als das
Wort, und ein Klick daneben ging ins Leere; der Name bleibt als sichtbarer Hinweis, dass es
die Geste gibt. Beim Aufklappen wird die Karte herangeholt — sie steht unter der ganzen
Liste, und mit Vorschlägen, Erklärtext und Kennzahlen darüber lag sie ausserhalb des
Sichtbaren.

**`BudgetPostenliste` und `BudgetFortschreibung` liegen in `bausteine/`**, weil sie jetzt
zwei Bereiche bedienen.

### Schema

- **neu `budget_betrag`** (`budget_id`, `ab_monat`, `betrag`) — die Reihe der Beträge je
  Budget, Fremdschlüssel mit CASCADE. Die Migration übernimmt den bisherigen Wert als erste
  Version, gültig ab dem Startmonat des Budgets.
- **entfällt `budget.betrag_pro_monat`** — aufgegangen in der Reihe.

## [0.18.0] — 2026-08-23

Die Runde, in der das Schema aufgeräumt wird — und in der die App anfängt, sich zu merken,
was mit einer Buchung geschehen ist.

### Geändert

**Der Beleg und was wir daraus gemacht haben, stehen getrennt.** `umsatz` trug dreierlei
in einer Zeile: die Rohdaten, wie die Quelle sie lieferte; die Zuordnung; und den Zustand
unserer Verarbeitung. Das erste darf sich nie ändern, das letzte ändert sich bei jeder
Durchsicht — in einer Tabelle trennt das nur Disziplin, und Disziplin hält keinen Randfall
aus. Es sind jetzt `umsatz_roh` und `umsatz_verarbeitung`.

Nicht die Kardinalität trennt hier: 1:1 gehörte nach Lehrbuch in eine Tabelle. Es ist der
Lebenszyklus. Die Probe darauf ist „auf den Stand der Quelle zurückgehen" — das wird ein
`DELETE` auf einer Tabelle, und die Rohzeile merkt nichts davon.

Nach oben bleibt es EIN `Umsatz`. Sichtbar wird die Trennung nur an den Schreibwegen, und
das ist der eigentliche Gewinn: `anlegen` schreibt beides, `speichern` nur den Stand,
`ergaenzen` als einzige noch Rohdaten — und dort nur Fehlendes. Vorher konnte eine blosse
Statusänderung unbemerkt Rohfelder mitziehen.

**Die Kontozuordnung gehört nicht zum Beleg.** Die Quelle liefert eine IBAN — das ist
Beleg. Welches unserer Konten gemeint ist, ist unsere Zuordnung, und der Verbuchen-Dialog
lässt sie ändern. Was der Mensch korrigieren darf, ist kein Beleg.

**Die Vertragszuordnung steht an der Buchung.** `vertrag_zuordnung` hielt eine N:1-Beziehung
in einer Tabelle mit `istbuchung_id` als Primärschlüssel, also 1:1 zur Buchung — nach
Kardinalität gehört das als Spalte dorthin, wie `kategorie_id` daneben. Der Anlass war
handfest: es standen Zuordnungen zu Buchungen da, die es nicht mehr gab.

Die subtile Stelle dabei: in der alten Tabelle trug die blosse EXISTENZ der Zeile die
Aussage „hier wurde entschieden". Als Spalte wäre `vertrag_id IS NULL` zweideutig — „noch
nie zugeordnet" gegen „gehört ausdrücklich zu keinem Vertrag". Das trägt jetzt
`vertrag_herkunft`; ohne die Unterscheidung käme ein von Hand korrigierter Fehlgriff der
Automatik beim nächsten Abgleich zurück.

**Das ganze Schema hat Fremdschlüssel.** Bis hierher war jede Verbindung zwischen zwei
Tabellen eine blosse Textspalte mit einer ID darin, und drei Sorten Widerspruch hatten sich
darüber angesammelt — verbuchte Umsätze ohne Buchung, Zuordnungen zu gelöschten Buchungen,
Verweise auf gelöschte Kategorien. Alle drei waren messbar, keine Theorie.

Die Löschregeln sind fachliche Entscheidungen und keine Formsache: CASCADE, wo das
Angehängte ohne sein Gegenstück gegenstandslos ist (Aufteilungen einer Buchung, Werte eines
Depots); SET NULL, wo der Verweis wegfällt, die Zeile aber richtig bleibt (eine gelöschte
Kategorie macht eine Zahlungsregel nicht falsch, nur uneingeordnet); RESTRICT, wo ein
Löschen ein Fehler wäre (ein Konto mit Buchungen darf nicht verschwinden).

### Hinzugefügt

**Änderungen an Buchungen stehen im Journal.** Der Beleg war geschützt, die BUCHUNG nie:
jede Änderung überschrieb still, jedes Löschen löschte wirklich, und was vorher dastand,
war danach nicht mehr feststellbar — auch nicht für den, der es selbst geändert hat. Das
ist der Kern dessen, was die GoBD Unveränderbarkeit nennen, und die einzige ihrer
Forderungen, an der diese App wirklich vorbeilief.

`buchung_journal` hält jedes Anlegen, Ändern und Löschen fest, mit dem GANZEN Zustand
vorher und nachher. Es trägt bewusst KEINEN Fremdschlüssel auf die Buchung: es muss die
Löschung überleben, sonst protokolliert es genau den Fall nicht, für den es da ist.

Wie weit die App den GoBD folgt und was bewusst offen bleibt — Storno statt Löschen, wer
etwas geändert hat, Fälschungssicherheit —, steht jetzt in der `CLAUDE.md`.

**Mehrere Statements laufen atomar.** `tauri-plugin-sql` führt jedes Statement über den
Verbindungs-Pool aus und bekommt dabei irgendeine Verbindung; ein `BEGIN` landete damit auf
der einen, die Schreibvorgänge auf anderen. Über das Plugin war eine Transaktion also nicht
möglich — auch zur Laufzeit nicht, nicht nur in Migrationen. Ein eigener Command hält jetzt
eine Verbindung fest.

Sichtbar wird das an einer Stelle sofort: das Ledger schrieb die Buchung, löschte dann alle
Aufteilungen und legte sie neu an. Brach es dazwischen ab, stand die Buchung ohne ihre Teile
da, und Σ Teile ≠ Betrag — eine Invariante, die der Kern voraussetzt.

**Ein zweiter Abrufweg neben FinTS.** Für ein Institut, das kein FinTS anbietet, liegt eine
eingebettete Bibliothek bei, hinter einem Experimente-Schalter.

**Die Bank liefert drei Angaben mehr.** Der Fork von `lib-fints` liest jetzt die IBAN des
Gegenkontos auch aus MT940 (Unterfeld `?38`), den SEPA-Verwendungszweckcode und den
Empfänger hinter einem Zahlungsdienstleister.

Die IBAN ist der greifbarste Gewinn: bisher trug `remoteAccountNumber` je nach Format die
IBAN ODER die nationale Kontonummer, und über MT940 kam deshalb nie eine Gegen-IBAN an.
Der Zweckcode (`SALA`, `RENT`) ist eine Einordnung, die die Bank schon vorgenommen hat —
anders als die Umsatzart kein Vokabular, das je Institut anders aussieht. Und der
Endempfänger steht NEBEN der Gegenpartei: dort bleibt der Dienstleister, und der ist bei
jedem Händler derselbe.

**Ein Werkzeug, das Migrationen gegen echte Daten fährt.** `npm test` prüft sie gegen
sql.js — und das hat Fremdschlüssel standardmässig AUS, während sie in der App AN sind.
Eine Migration kann deshalb grün sein und in der App scheitern oder still Daten löschen.
Genau das ist beim Umbau passiert; gefunden hat es eine Probe gegen eine Lesekopie.

### Behoben

**Die Verwaltung war stumm.** Von den Tabellen der App waren zwei klickbar, und in der
ganzen Verwaltung ging nichts — obwohl genau dort die Wege liegen, die man gehen will.
Jetzt führt der Bezeichner weiter: unter der Kontentabelle klappen die eingelesenen Zeilen
auf, unter einem Bankzugang seine Konten und darunter seine Importe.

Der Link sitzt im Bezeichner und nicht auf der Zeile. `DataTable` kann die ganze Zeile
klickbar machen, und das sieht man ihr nicht an — der Cursor wechselt, sonst nichts. Wer
eine Tabelle vor sich hat, probiert nicht jede Zeile durch.

**Die Importliste eines Bankzugangs war leer, obwohl abgerufen wurde.** Die Spalte, die den
Zugang am Lauf festhält, kam erst später dazu; alle Abrufe davor haben sie leer und fielen
damit aus der Liste. Das ist die schlechteste Art zu irren, weil sie aussieht wie eine
Auskunft. Nachgetragen wird über die Zeilen des Laufs und, für die Läufe ohne Zeilen, über
den Dateinamen — beide Wege prüfen auf Eindeutigkeit.

**Eine Erstattung wurde beim Einsortieren zur Ausgabe.** Sie kam als Zufluss herein, wurde
in die Kategorie gelegt, in der die Ausgabe stattgefunden hatte — dort gehört sie hin, damit
sie das Budget entlastet —, und belastete es danach ein zweites Mal. Die Ursache: das
Vorzeichen wurde beim Bearbeiten aus dem CHARAKTER neu gebildet, und die Kategorie gibt
„Aufwand" vor.

Das Betragsfeld ist bei Online-Konten gesperrt. Es hat also niemand etwas eingegeben, das
sich hätte ändern dürfen. Die Regel lautet jetzt: bei einer von Hand erfassten Buchung folgt
das Vorzeichen dem Charakter, bei einer importierten kommt die Richtung vom Beleg. Die Bank
hat gebucht, wohin das Geld floss — das ist eine Tatsache, und eine Einordnung dreht keine
Tatsache um.

### Entfernt

- **Das Register „Herkunft"** in der Verwaltung. Es stellte dieselbe Frage ein zweites Mal,
  seit die Kontentabelle selbst aufklappt.
- **Der gespeicherte Dublettenverdacht.** Er wurde beim Import geschrieben und von keiner
  Anzeige gelesen — sämtliche Dublettenanzeigen rechnen ihn beim Hinsehen, und das aus
  gutem Grund: ein angeschriebener Verdacht gilt für den Stand von damals.
- **`umsatz_roh.format`.** Eine Zeile gehört zu genau einem Lauf, und der Lauf trägt das
  Format bereits.

## [0.17.0] — 2026-08-21

Die Runde, in der der Bankabruf erwachsen wird — und in der die App zum ersten Mal etwas
kennt, das kein Zahlungskonto ist.

### Geändert

**FinTS läuft gegen einen Fork von `lib-fints`.** Die bisherige Leitentscheidung lautete
„kein Patch, kein Fork"; sie gilt so nicht mehr. `package.json` zeigt auf
`Superheld/lib-fints#workshop`, und die vier Änderungen dort sind upstream als Pull Request
angeboten — es geht also nicht darum, die Bibliothek zu umgehen, sondern darum, nicht auf
sie warten zu müssen. Sobald sie in einem npm-Stand sind, geht die Abhängigkeit zurück auf
die Version; der Code hier muss sich dafür nicht ändern.

Zwei der vier Änderungen wirken sofort:

- **Konten werden über das Konto adressiert, nicht über die Kontonummer.** Die
  Bibliothek nahm bei einer geteilten Nummer still das erste passende Konto — bei einem
  Institut, das Girokonto und Depot unter derselben Nummer führt, beantwortete ein Abruf
  damit die Frage für das falsche Konto. Dagegen stand hier eine Sperre, die dem zweiten
  Konto den Abruf ganz verwehrte. Die Sperre ist ersatzlos weg.
- **Die Kontoverbindung folgt den HISPAS-Parametern der Bank.** Damit geht CAMT bei
  Instituten durch, die es vorher mit `3010 Kontonummer ist ungültig` ablehnten; der
  Rückfall auf MT940 wird vom Regelfall zur Ausnahme.

**Ein Depot ist kein Konto.** Was die Bank als Depot meldet, liegt in eigenen Tabellen
(`depot`, `depotwert`, `depotposition`) und nicht im Kontenbestand. Der Grund ist keine
Ordnungsliebe: ein Zahlungskonto hat einen Anfangsbestand und Buchungen, aus denen sich
sein Stand ergibt — ändert er sich, ist etwas geflossen. Ein Depotwert ändert sich täglich,
ohne dass irgendetwas passiert wäre. Er ist eine Beobachtung zu einem Stichtag, und aus
Beobachtungen lässt sich weder eine Zahlung ableiten noch ein Budget belasten.

**Konten haben jetzt eine Klasse neben ihrem Typ.** Der Typ sagt, WAS ein Konto ist (Giro,
Tagesgeld, Depot), die Klasse, WOFÜR es da ist (verfügbar, Rücklage, Vorsorge). Daran hängt
genau eine Rechnung: nur „verfügbar" zählt zu den liquiden Mitteln. Beides deckt sich
nicht — dasselbe Tagesgeldkonto kann Alltagsreserve oder zweckgebundene Rücklage sein, ohne
dass sich sein Typ ändert. Die drei Klassen sind ein Anfang, kein fertiges Modell; was
Rücklage und Vorsorge außer dem Namen trennen soll, ist offen.

### Hinzugefügt

**Das Bankfähigkeitsprofil.** Jede Bank meldet in jedem Dialog mit, was sie kann: wie weit
sie Umsätze vorhält, welche Formate sie kennt, welche Vorgänge sie je Konto freigibt, welche
TAN-Verfahren es gibt. Davon wurde bisher ein einziger Wert gelesen und der Rest mit der
Sitzung verworfen. Jetzt steht das Profil am Zugang und ist ohne Anmeldung einsehbar — die
Frage „warum holt der Abruf nur 30 Tage" kostet damit nicht mehr die PIN.

Drei Dinge hängen daran: der **Erstabruf** holt, was die Bank vorhält, statt fester 30 Tage;
ein zu großer Zeitraum wird **gedeckelt und gemeldet**, statt still weniger zu liefern; und
das **TAN-Verfahren ist wählbar**, wo eine Bank mehrere anbietet.

**Depots, vollständig.** Der Abruf holt jede Depotaufstellung mit, die die Bank freigibt.
Die Übersicht zeigt den Stand mit Stichtag und die Positionen, die Analyse den Wertverlauf
über den gewählten Zeitraum, und im Kontobereich bekommt ein Depot den Bestand statt einer
Auszugsliste, die dort dauerhaft leer stünde. Ausdrücklich eine reine Wertbetrachtung und
keine Rendite: Zukäufe und Entnahmen stecken mit drin und sind aus den Beständen allein
nicht herauszurechnen.

**Ein freier Abrufzeitraum.** Die festen Stufen decken die üblichen Fälle ab, aber nicht
den, um den es beim Ersetzen eines Dateibestands geht — dessen Zeitraum ist eine beliebige
Zahl. Daneben steht, wie weit die gewählte Bank überhaupt zurückreicht.

**Der `lib-fints`-Skill liegt im Repo** (`.claude/skills/lib-fints/`) statt nur im
Benutzerverzeichnis. Er beschreibt beide Stände der Bibliothek, weil zwei der dort
genannten Fallen nur für den npm-Release gelten.

### Behoben

**TAN mit Enter bestätigen.** Beim Abtippen liegt die Hand auf der Tastatur; zur Maus zu
greifen war genau dort der unnötigste Weg.

**Das getragene Umsatzformat wird gelesen, nicht nur gemerkt.** Wo der Rückfall auf MT940
dauerhaft nötig ist, kostete jeder Abruf eine ergebnislose Bankrunde. Das gemerkte Format
entscheidet jetzt die Reihenfolge der beiden Versuche — und nur die: der zweite Versuch
bleibt in beiden Richtungen, damit ein Institut, das CAMT nachrüstet, von selbst wieder
darauf kommt.

## [0.16.0] — 2026-08-20

Eine Aufräumrunde ohne neue Funktion: das Repo ist so sortiert, dass man beim Draufschauen
sieht, worum es geht, und die Regeln stehen dort, wo man sie beim Schreiben liest. Nach
außen ändert sich nichts — die App kann danach genau dasselbe wie vorher.

### Geändert

**Alle drei Schichten nach Fachbereichen sortiert.** Vorher lagen `adapters/ui/` mit 39
Dateien, `application/` mit 37 und `core/` mit 24 flach nebeneinander; die Zugehörigkeit
stand nur im Dateinamen-Präfix, was ein handgemachter Ersatz für den Ordner ist, der fehlt.
Jetzt bleibt die Schicht oben — die Architektur ist damit am Verzeichnisnamen ablesbar,
ohne dass man dafür Dokumentation gelesen haben muss —, und darunter kommt der Bereich, mit
denselben Namen über Kern, Anwendung und Oberfläche. Die Zuordnung ist gemessen, nicht
geschätzt: was zwei oder mehr Bereiche benutzen, ist ein Baustein; was einer benutzt, gehört
in dessen Ordner. `core/` bekam dabei einen anderen Schnitt als die äußeren Schichten, weil
es nach Abstraktion geschichtet war und nicht nach Fachlichkeit — die Primitive (Geld,
Datum, Währung, Zahlungsregel, Muster, Fehler, Region) liegen in `basis/`.

**Die Regeln stehen je Schicht.** Eine `CLAUDE.md` in einem Unterverzeichnis lädt erst, wenn
dort gearbeitet wird. Aus einer Datei mit 342 Zeilen sind sechs geworden: Kern, Anwendung,
Persistenz, Oberfläche und geteilte Bausteine tragen ihre eigenen; oben bleibt die
Orientierung und das, was überall gilt. Jede Regel steht an genau einer Stelle.

**`ds/` ist in `bausteine/` aufgegangen.** Das Design-System ist eine Vorlage, keine Vorgabe
— die Trennung in „kopiert, nicht anfassen" und „eigenes" kostete ein Verzeichnis und
erzeugte eine Doktrin, die so nicht gilt. Was bleibt, sind die zwei Fallen, die man kennen
muss: `DataTable` ist hier die App-Fassung, und der `Input` des Systems kann kein `onChange`.

**`src/test/` heißt `src/testwerkzeug/`.** Dort lagen nie Tests, sondern Harness, Setup und
Fixture-Bau; alle Testdateien liegen neben ihrem Code.

**Die README richtet sich an Besucher** statt an Werkzeuge: die Idee der App, die
Entscheidungen dahinter und was bewusst fehlt. Architektur und Arbeitsregeln stehen in den
`CLAUDE.md`-Dateien, `ARCHITEKTUR.md` ist darin aufgegangen. Maschinenspezifische Rezepte
(Pfade, `sqlite3`-Aufrufe, Cache-Verzeichnisse) liegen in `CLAUDE.local.md` außerhalb des
Repos.

### Hinzugefügt

**Ein Wächter über die Doku-Verweise** (`src/doku.test.ts`): jeder Pfad, den eine
versionierte Markdown-Datei nennt, muss selbst versioniert sein. Nicht „existiert im
Arbeitsbaum" — genau das war die Täuschung, an der schon zweimal ein Verweis zerbrochen ist:
für den, der das Verzeichnis lokal hat, stimmt der Satz, für einen frischen Klon führt er
ins Leere.

**Tests für Bedienpfade, die nie ausgeführt wurden:** dass „Gegenstand bearbeiten" keinen
zweiten anlegt, dass „ersetzt" den Rücklagen-Zyklus neu startet, dass eine Aufteilung den
Betrag der Buchung genau treffen muss, und dass der Saldo-Verlauf auch bei einer einzigen
Stützstelle oder konstantem Wert etwas Sinnvolles zeichnet statt durch null zu teilen.

### Behoben

- **Ein veralteter Kommentar im Testharness** behauptete, die Screens sprächen direkt mit
  den SQLite-Repositories — die Regel, die in 0.15.0 abgeschafft wurde.
- **Drei tote Verweise in Code-Kommentaren** auf Dateien, die es nicht mehr gibt.

## [0.15.0] — 2026-08-20

Eine Bankzeile geht jetzt ohne Zwischenstopp ins Konto. Damit fällt die Warteliste weg,
in der man sie vorher abnicken musste — und mit ihr die Stelle, an der eine Dublette
hängen blieb. Die Frage „steht das schon drin?" ist deshalb dorthin gewandert, wo beide
Zeilen nebeneinander stehen: in den Kontoauszug. Dazu kommt die Gegenfrage, die vorher
niemand beantworten konnte: *fehlt* etwas, und seit wann.

Innen liegt die größere Änderung. Die Oberfläche kennt seit dieser Runde nur noch die
Anwendungsschicht, und ein Test hält das fest.

### Hinzugefügt

**Kontostands-Anker.** Was an einem Stichtag wirklich auf dem Konto lag — von der Bank
gemeldet oder von Hand gezählt (Kassensturz, auch fürs Bargeld). Ein Anker ist eine
**Beobachtung, kein Rechenergebnis**: er wird nie ungültig und nie neu berechnet, auch
nicht, wenn später eine Buchung davor eingefügt wird. Was sich ändert, ist die Differenz,
und genau die will man sehen. Anker werden aufgehoben statt überschrieben — erst mehrere
sagen, in welchem ZEITRAUM eine Lücke entstand. `abweichungsfenster` rechnet Anker gegen
Anker und kommt dabei ohne den Anfangsbestand aus: der ist selbst nur geschätzt (er
überbrückt die Zeit vor dem ersten Import), und ein falscher verschiebt jede Abweichung um
denselben Betrag, ohne die Differenz zwischen zwei Ankern anzutasten. Aus „irgendwo in
Tausenden Buchungen mehrerer Jahre fehlt etwas" wird damit ein Zeitraum von wenigen Wochen.

**Anfangsbestand abgleichen** — einmalig, mit Vorschau und auf Zuruf. Die Differenz
wandert dorthin, wo sie hingehört, solange der Anfangsbestand nur die fehlende
Vorgeschichte überbrückt. Ausdrücklich **nicht** still bei jeder Anzeige: danach wäre jede
neue Abweichung unsichtbar, und das ist der Detektor, den man gerade scharfgestellt hat.

**Dubletten im Kontoauszug.** Beide Zeilen tragen die Markierung — es gibt kein Original.
Gründe im Klartext, ein Sprung zum Gegenstück, ein Filter „könnten doppelt sein", und
„kein Duplikat" für den Fall, dass der Finder danebenlag. Festgehalten wird das PAAR, denn
dass A nicht dasselbe ist wie B, sagt nichts über A und C. Geprüft wird beim Hinsehen, nicht
einmalig beim Import: ein Verdacht vom Importtag gälte für den Stand von damals. Gewertet
wird nur über Lauf-Grenzen hinweg — am echten Bestand lag die Mehrheit aller Paare im
selben Lauf und war durchweg echte Mehrfachzahlung.

**Massenbearbeitung im Register.** Kategorie oder Bezeichnung für dreißig Zeilen auf
einmal, Löschen mit zweiter Frage. Die Kästchenspalte erscheint erst, wenn man sie
einschaltet — eine dauerhafte macht aus einer Leseansicht ein Formular.

**Budgets: zwei Arten statt dreier, in EINEM Aggregat.** Vorher drei Arten in zwei
Tabellen (`budget` mit Periode, `topf` als Puffer und als Spartopf). Alle drei beantworten
dieselbe Frage — was lege ich monatlich für X zurück? — und unterscheiden sich nur darin,
ob der Rest zum Monatsersten verfällt. Übrig bleibt `art` = monatlich | aufbauend und
genau eine Zahl. Neu ist die Verschachtelung (Freizeit monatlich, darin Urlaub aufbauend;
das Enkelbudget hängt am nächsten Dach) und die Konto-Bindung für aufbauende Budgets.

**Übersicht und Analyse getrennt.** Die Übersicht beantwortet „wie stehe ich gerade da?" —
drei Monatskarten, darunter die Budgets dieses Monats mit ihrem Rest, umschaltbar auf
vergangene Monate. Alles, was einen ZEITRAUM auswertet, steht jetzt unter Analyse. Die
Monatskarten zeigen Einzelposten statt Summen, Budgets lassen sich aufklappen, und jede
Spalte sagt getrennt, was geplant und was tatsächlich übrig ist.

**Ein ausführbarer Architektur-Test** (`src/architektur.test.ts`, läuft in der CI): `core`
importiert nichts nach außen, `application` kennt nur `core`, und die UI fasst weder
`core/` noch `adapters/persistence/` an. Seine Ausnahmeliste ist leer, und ein eigener
Test schlägt fehl, sobald ein Eintrag darin nichts mehr verletzt — damit kann sie nicht
verrotten.

### Geändert

- **Die Oberfläche kennt nur noch die Anwendungsschicht.** Die Regel galt lange nur fürs
  Schreiben: 22 Schreibzugriffe liefen über Use-Cases, aber 144 LESEzugriffe gingen direkt
  ans Repository. Leseregeln hatten damit keine Heimat — „welche Buchung zählt gegen ein
  Budget" war an drei Stellen erfunden und an der vierten vergessen. Alle 27 Screens sind
  migriert; Vokabular reicht `application/index.ts` durch, alles, was AUSWÄHLT oder
  RECHNET, liegt hinter einem Use-Case, und die Verdrahtung steht in `adapters/dienste.ts`
  statt in hundert Repository-Importen quer durch die Screens.
- **Der Bankabruf bucht direkt.** Was die Bank meldet, IST passiert — daran gab es nichts
  zu bestätigen, und der Schritt bestand in der Praxis nur aus Klicken. Seit dieser Runde
  gilt das auch für Verdachtsfälle: sie stehen im Auszug, mit allem Zusammenhang.
- **Die Import-Inbox ist die einzige Vorstufe** und gehört dem Dateiimport. Eine Datei ist
  kein Kontoauszug: sie kann alt sein, überlappen oder aus einer anderen App stammen. Sie
  zeigt jetzt den Dublettenverdacht an der Zeile, lässt den vollen Buchungsdialog zu jedem
  Entwurf öffnen und hat einen Weggelegt-Bereich mit Rückweg.
- **Löschen hängt an der HERKUNFT, nicht am Konto.** Vorher war alles auf einem Konto mit
  Bankverbindung tabu, auch das, was per Datei dorthin kam — die Bank kennt diese Zeilen
  gar nicht und holt sie nicht zurück.
- **Nicht jeder Vertrag ist ein Abo.** Arbeitsvertrag, Mietvertrag, Kindergeld:
  wiederkehrende Zahlungen mit Fristen, aber niemand sucht dort die nächste Gelegenheit
  auszusteigen. Neue `art` am Vertrag; die Kündigungswarnung gilt nur noch Abos.
- **Ein Ton für Geld, Icons für Zeilenaktionen.** Plus grün, Minus `--warn-deep`, Null
  neutral — an einer Stelle (`geldFarbe.ts`) statt in jedem Screen. Zeilenaktionen sind
  Icons, deren Text in `title`/`aria-label` wandert, statt zu verschwinden.
- **Die Kontotabelle ist entschlackt**, Suche greift auch über Beträge, das Jahr steht im
  Register, und der Kontokopf sagt, woraus der Stand entsteht.
- **CLAUDE.md hält nur noch Systemdesign** — was wir bauen, wo es liegt, nach welchen
  Regeln. Vorfälle und Datenstände stehen außerhalb des Repos.

### Behoben

- **Vertragsraten zählten gegen ihr Budget.** Auf der Übersicht stand dasselbe Budget
  oben ohne Verbrauch und darunter weit über seinem Rahmen — beides aus denselben Daten.
  Die Regel steckte nicht in der Funktion, sondern in der Liste, die der Aufrufer übergab. `budgetVerbrauch`/`budgetBuchungen`/`budgetStand` nehmen jetzt eine
  `BudgetSicht` mit Pflichtfeld `vertragsBuchungen`; der Compiler hat alle Aufrufer
  gefunden.
- **Verwaiste Umsätze.** Wer eine Buchung über die Sammelbearbeitung entfernte, ließ ihren
  Umsatz auf „verbucht" stehen, mit einer Buchungs-ID, die ins Leere zeigte — am echten
  Bestand ein paar Dutzend Zeilen, die dadurch weiter als Dublette angemahnt wurden. Use-Case repariert,
  Bestand über Migration 33 aufgeräumt.
- **Der Dublettenfilter blieb hängen**, wenn der letzte Verdacht erledigt war: der Knopf
  verschwand, der Filter nicht, und die Tabelle stand leer da. Der Erfolg sah aus wie ein
  Datenverlust.
- **Der Buchungsdialog rechnete Dubletten anders als der Auszug** — gegen einen anderen
  Bestand, ohne zu prüfen, ob es das Gegenstück noch gibt. Beide Rechenwege liegen jetzt
  in `application/dubletten/dublettensicht.ts`, mit der Begründung, warum es genau zwei Fragen gibt.
- **Der Abruf hängte frisch gebuchte Zeilen nicht an ihre Verträge** — bis jemand zufällig
  einen Verträge-Screen öffnete, zählte jede Vertragsrate gegen ihr Budget.

### Entfernt

- **Die Warteliste am Konto** samt Spalte „Neu" und dem Block „Neu von der Bank".
- **`bank_saldo` an der Kontozuordnung** — der gemeldete Stand ist jetzt ein Anker
  (Migrationen 35/36, in getrennten Versionen, weil die eine liest, was die andere abräumt).
- **`core/bankAbweichung`** — sie verglich den gemeldeten Stand gegen ALLE Buchungen;
  mit einer Anker-Historie wäre das ein systematischer Fehler.
- **Töpfe, Szenarien und die Deckungsrechnung** — aufgegangen in den Budgets bzw. im
  Monatsausblick.

## [0.14.0] — 2026-08-19

Die App holt sich die Buchungen jetzt selbst bei der Bank — und, was mehr Arbeit war:
sie kann sagen, ob sie damit vollständig ist. Dazwischen liegt alles, was eine
abgerufene Zeile durchläuft, bis sie im Konto steht.

### Hinzugefügt

**FinTS-Abruf (S-6).** PIN/TAN über `lib-fints`, Transport über `tauri-plugin-http`
(Bankserver senden keine CORS-Header, die Webview allein käme nicht durch). Die Bank
wird aus der Liste der Deutschen Kreditwirtschaft gewählt — 1735 Institute mit BLZ, Ort
und FinTS-Endpunkt liegen im Repo, die Registrierungsnummer ausdrücklich nicht: sie steht
in der `.env`, und ein Test scheitert, sobald sie in einer versionierten Datei auftaucht.
Zugänge und Kontozuordnungen sind dauerhaft, Abruf auf Knopfdruck.

**Dublettenfinder** (`application/import/dublette.ts`) — deterministisch und
quellenagnostisch, er vergleicht Bankzeile gegen Dateizeile, ohne zu wissen, welche
welche ist. Kein Modell: die Frage ist Identität, nicht Ähnlichkeit, und bei einer
Fehlentscheidung muss der Grund lesbar sein. Betrag und Konto sind harte Vorbedingungen,
darüber ein Punktesystem aus Datum (Buchungstag ODER Valuta), Gläubiger-ID plus
Mandatsreferenz, Zweck-Präfix und Gegenpartei. Am echten Bestand gemessen: die grosse Mehrheit
identisch, eine Handvoll zur Bestätigung vorgelegt, einzelne wirklich neu; ein Reimport
derselben Datei erkennt jede Zeile wieder, in wenigen Millisekunden. Wird eine Zeile wiedererkannt, entsteht keine zweite —
die vorhandene bekommt die Felder, die ihr fehlen.

**Bankabgleich.** Bei jedem Abruf wird der Kontostand geholt, den die BANK meldet, und
gegen den gerechneten gestellt. Das ist der Unterschied zwischen „in sich schlüssig" und
„nachweislich vollständig": ohne eine zweite, unabhängige Quelle sieht ein Konto mit einer
fehlenden Buchung genauso richtig aus wie eines ohne. Die Differenz steht im Kontokopf und
als Spalte in der Übersicht, mit Vorzeichen und Deutung — Bank hat mehr heißt fehlende
Einnahme, App hat mehr heißt fehlende Ausgabe oder Dublette. Ohne Toleranz: ein Cent ist
eine fehlende Buchung, kein Rundungsfehler.

**Ein Buchungsdialog für drei Rollen** — anlegen, Entwurf prüfen, bearbeiten. Vorher
waren es zwei Masken mit denselben fünf Feldern; jede Erweiterung war doppelt zu bauen
oder blieb auf einer Seite liegen (so fehlte im Anlegen das Konto). Der Entwurfs-Modus
schreibt nichts, bis man drückt: Übernehmen bucht, Verwerfen legt weg, Wegklicken lässt
alles stehen. Tag und Betrag sind dort fest — das ist die Aussage der Bank, keine
Eingabe. Umbuchung und Vertragszuordnung lassen sich schon am Entwurf entscheiden.

**Konten als eigener Bereich**, online wie offline in einem Anlege-Dialog, mit
sichtbarer Verbindung und wartenden Buchungen je Konto. Die Verwaltung läuft jetzt über
Register statt Klappkarten.

### Geändert

- **Abgerufene Buchungen stehen beim Konto, nicht in der Import-Inbox.** Die Inbox ist
  der Ort für den gelegentlichen Dateiimport; ein Bankabruf ist Alltag und gehört dorthin,
  wo man auf das Konto schaut.
- **Der Abrufzeitraum ist wählbar** (fortlaufend / 30 / 90 / 180 / 360 Tage). Ein
  ausdrücklicher Wunsch gewinnt gegen den letzten Stand.
- **Das Konto einer Buchung ist änderbar.** Der Konto-Match des Imports ist eine
  Vermutung; wer die Buchung vor sich hat, korrigiert sie. Bei einem Umbuchungs-Bein
  verweigert der Use-Case den Wechsel — das Gegenkonto steht am anderen Bein.
- **„Löschen" sagt jetzt, was es tut:** bei importierten Buchungen bleibt die Bankzeile
  erhalten und steht danach wieder unter den Entwürfen.

### Behoben

- **Verworfene Bankzeilen waren unerreichbar.** Verwerfen war ein Endzustand, die Zeile
  stand in keiner Oberfläche, und einen Rückweg gab es im Code nicht — eine
  versehentlich verworfene Zeile nahm ihren Betrag aus dem Kontostand mit, ohne Spur.
  Jetzt sichtbar unter „Weggelegt", mit derselben Dublettenprüfung wie oben (steht das
  Gegenstück wirklich im Bestand?) und mit Rückweg.
- **Eine Umbuchung zwischen zwei unbestätigten Entwürfen** ließ sich nicht als solche
  bestätigen: die Paarung entsteht beim gemeinsamen Verbuchen, und das Gegenbein liegt
  per Definition auf einem anderen Konto. Es wird jetzt mitgenommen.
- **„Bestätigen & bearbeiten" bestätigte nur** — der Callback hielt einen veralteten
  Zustand fest, in dem die eben erzeugte Buchung nicht sein konnte.

### Sicherheit

- **Eine echte Kontoverbindung stand in zwei Tests.** Unter einem erfundenen
  Institutsnamen eine echte Bankleitzahl samt echter Kontonummer, zusammengesetzt zu
  einer gültigen IBAN. Der erfundene Name macht die Zahlen nicht anonym. Ersetzt durch
  frei erfundene Werte und aus der noch nicht veröffentlichten Historie entfernt.
- **Ein Empfängername in einem Test** las sich wie ein echter Personenname und stand
  zusammen mit Betrag und Verwendungszweck da. Ersetzt. Er steht allerdings bereits in
  der veröffentlichten Historie (8d2f5b4).

## [0.13.0] — 2026-08-17

Zwei Themen, die dasselbe Ziel haben: die App soll die Arbeit erkennen, statt sie
abzufragen. Verträge zeigen jetzt auf echte Buchungen statt auf einen Namen, und
Buchungen bekommen ihre Kategorie selbst — aus einem Modell, das auf den eigenen
Korrekturen trainiert ist und jede Entscheidung begründet.

### Hinzugefügt

**Automatische Kategorisierung.** Eine importierte Zahlung ohne mitgelieferte Kategorie
kam bisher unkategorisiert in der Inbox an — der Normalfall für jeden Bankimport (CSV,
FinTS). Jetzt entscheidet eine Kette, von „festgelegt" zu „geraten":

  Umbuchung → Festlegung → Vertrag → Modell → Import-Kategorie

- **Klassifikator** (`core/klassifikator`): multinomiale logistische Regression über
  Bag-of-Words, rein, zero-dep. Linear ist Absicht — der Lern-Spike zeigte MLP und
  tief+breit gleichauf, der Deckel ist daten- und nicht modelllimitiert. Bei einem
  linearen Modell IST die Begründung das Modell: jede Entscheidung zerfällt ohne
  Näherung in „woran lag es" (NORDHOFF → Lebensmittel: `emp=nordhoff` +2.30, `vwz:nordhoff`
  +2.19). Am echten Bestand **89,1 % im Mittel über fünf Splits** (bester Einzelsplit
  90,5 % — bewusst nicht als Kalibrierziel genommen), 137 ms über 3689 Beispiele.
  Determinismus über einen gesetzten Generator statt `Math.random`: zweimal „Training
  starten" muss dasselbe Modell ergeben.
- **Merkmalsextraktion** mit getrennten Namensräumen (`emp=` ganzer Empfänger, `emp:`
  seine Einzelwörter, `vwz:`, `gid:`, `vz:`), am echten Bestand kalibriert: angeklebte
  Nummern werden abgeschnitten statt das Wort wegzuwerfen (ohne das fielen `debitkarte`
  und der Bankname komplett aus dem Vokabular), Grenze bei drei
  Stellen, damit `o2` heil bleibt; maskierte Kartennummern (`xxxx`, 1060×) fliegen raus.
- **Vier Karten in den Einstellungen** entlang des tatsächlichen Trainingsablaufs:
  Trainingsdaten → Merkmale → Ausschlüsse → Erkennungsmodell. Merkmalsquellen sind
  einzeln abschaltbar, die Ausschlussliste ist pflegbar, und **„Wirkung messen"** sagt,
  was das Weglassen einer Quelle kosten würde (sechs Varianten über fünf Splits).
- **Verwechslungsmatrix** statt Schwächenliste: nicht nur wie oft eine Kategorie
  danebengeht, sondern wohin. Dünn gespeichert — bei 49 Kategorien wären es 2401 Zellen,
  von denen auf echten Daten 50 belegt sind.
- **„Was die Erkennung hier sieht"** im Buchungsdialog: die Merkmale DIESER Zahlung, je
  mit ihrer Trennschärfe über den ganzen Bestand, dazu der Modellvorschlag samt
  Beitragszerlegung. Ausschlüsse lassen sich dort pflegen, wo der Beleg liegt.
- **Festlegungen** („immer bei diesem Empfänger"): das dünne Overlay über der Erkennung,
  für Aussagen, die halten sollen. Empfängermuster → Kategorie, sonst nichts — keine
  Betragsspanne, kein Zeitraum. Sie entsteht nur auf ausdrückliche Zustimmung nach einer
  Korrektur; beim Annehmen ziehen die übrigen offenen Zeilen desselben Empfängers mit.
- **Rückwirkender Abgleich mit Vorschau.** Ohne ihn wirkte alles nur nach vorn: ein
  frisch trainiertes Modell ließe die 5280 vorhandenen Zahlungen unberührt. Rechnen und
  Schreiben sind getrennt — die Vorschau zeigt Übergänge statt Zeilen („52 × Sonstiges →
  Kinderbetreuung" mit Beispiel-Empfängern), einen eigenen Abschnitt für die Wechsel, die
  auch den Charakter ändern, und was warum übersprungen wurde. Geschrieben wird erst auf
  Bestätigung.
- **Kategorie-Herkunft an der Ist-Buchung** (Migration 20): `quelle` sagt, woher die
  BUCHUNG stammt, nicht woher ihre KATEGORIE stammt. Ohne diese Trennung kann kein
  automatischer Lauf unterscheiden, ob er seinen eigenen Treffer korrigiert oder eine
  Handentscheidung plattmacht.

**Vertrag ↔ Buchung, echt verknüpft** (Migration 19). Bis hierher zeigte ein Vertrag auf
KEINE Buchung; die Zugehörigkeit wurde jedes Mal neu aus dem Empfängernamen abgeleitet.
Das reicht für eine Pille und für nichts, was rechnet.

- **Erkennungsregel** je Vertrag (Merkmale, Betragsspanne, Zeitraum, Konto) — getrennt vom
  Vertrag wie die Zahlungsregel: der Vertrag beschreibt Konditionen, die Erkennung
  beschreibt Zuordnungspolitik. Die Standardspanne ist bewusst weit und unsymmetrisch
  (60 %…180 %): sie soll fremde Zahlungen an denselben Empfänger draußen halten, nicht die
  eigenen aussortieren.
- **Zuordnung mit Herkunft:** `automatisch` darf der Abgleich überschreiben, `manuell` nie.
  `vertrag_id NULL` ist keine fehlende Angabe, sondern die Aussage „gehört ausdrücklich zu
  keinem Vertrag" — ohne sie käme ein Fehlgriff bei jedem Lauf zurück.
- **Regel einsehen und nachsteuern**, mit **Live-Vorschau**: bei jeder Änderung steht
  darunter, welche Buchungen die Regel gerade trifft. Ohne sie wäre jede Anpassung ein
  Blindflug.
- **Typisierte Merkmale und Wildcards.** Jedes Merkmal trägt seine Art (`glaeubigerId` |
  `empfaenger`) und wird nur gegen das Feld seiner Art geprüft — vorher hing die
  Vorrangregel „ID schlägt Namen" an einer Vermutung. `*` steht für beliebigen Text; alles
  andere wörtlich (ein Punkt in „Petrossen" ist ein Punkt).
- **Vertrag aus einer Buchung anlegen**, mit Vorbelegung. Und umgekehrt: eine Buchung
  zeigt, wenn ihr Empfänger schon ein Vertrag ist — wer dort nur „Vertrag daraus machen"
  liest, legt beim zweiten Blick auf dieselbe Miete einen zweiten Mietvertrag an.
- **Vertragsvorschläge begründen sich.** Je Prüfung der gemessene Wert UND die Schwelle,
  gegen die geprüft wurde — der Wert allein sagt nicht, ob er knapp war. Wer sieht, dass
  68 Zahlungen im 30-Tage-Takt an dieselbe Gläubiger-ID gingen, entscheidet anders als bei
  drei Zahlungen mit schwankendem Abstand.
- **Vierte Vertrags-Ansicht: nach Kategorie.** Beantwortet, was weder Liste noch Turnus
  beantworten — wofür gehen die festen Kosten drauf. Gruppiert nach HAUPTkategorie:
  „Strom", „Gas", „Wasser" als drei Gruppen mit je einem Vertrag sagen weniger als eine
  Gruppe „Wohnen". Dafür neu im Kern: `hauptkategorie()`, bis zur Wurzel.

### Geändert
- **Die Einstellungs-Karten starten eingeklappt.** Der Inhalt hängt erst beim Aufklappen
  im Baum — damit läuft auch sein Ladeeffekt erst dann. Die Kategorisierungs-Karten ziehen
  den gesamten Ledger; das zu tun, obwohl jemand nur eine Person umbenennen will, war
  Arbeit für nichts.
- **Verträge auf einer Fläche.** Der Ansichts-Umschalter sitzt in der Card wie eine
  Filterleiste; die gruppierenden Ansichten sprengten den Screen vorher in eine Card je
  Gruppe, derselbe Bestand sah je nach Umschalterstellung aus wie ein anderer Screen.
  Tabellen dort sind bewusst nicht mehr sortierbar — eine angeklickte Spalte überschrieb
  genau die Ordnung, die die gewählte Ansicht ausmacht; daneben steht jetzt, wonach sie
  ordnet.
- **Vertragsmaske:** Konditionen (Laufzeit, Fristen) zugeklappt, mit Zusammenfassung in der
  Kopfzeile — sonst müsste man aufklappen, nur um zu sehen, ob es etwas zu sehen gibt.
- **Der Vertrag trägt eine Kategorie** (Migration 23), nicht nur seine abgeleitete
  Zahlungsregel. Was eine Buchung trifft, ist die Vertragszuordnung, und die zeigt auf den
  Vertrag.
- **Stoppwörter liegen in der Datenbank** (Migration 22), nicht mehr im Code. Blieben sie
  dort, bräuchte es zusätzlich eine Liste der Ausnahmen von der Liste. Damit revidiert:
  die frühere Entscheidung „fest im Code, nur einsehbar". Sie war unter der Annahme
  richtig, dass sich nicht messen lässt, welches Merkmal taugt — es lässt sich messen, und
  die Messung gehört in die App.
- **Monatsverlauf:** Einnahmen und Ausgaben auf gemeinsamer Grundlinie, beide nach oben.
  Divergierende Balken zwangen zum Spiegeln im Kopf.
- **Buchungsmaske:** Kategorie und Aufteilung sind EIN Block, weil nur eines von beiden
  gilt.

### Behoben
- **Die Vertrags-Kategorie war auf dem echten Bestand nie angekommen.** Nach Migration 23
  stand sie bei allen 16 Verträgen auf NULL, obwohl jeder eine Zahlungsregel mit Kategorie
  hatte: die laufende App hatte Version 23 verbucht, als die Migration erst aus dem
  `ALTER TABLE` bestand — der Nachtrag kam Minuten später und war damit für immer erledigt,
  ohne je gelaufen zu sein. Die Vertragsstufe der Kategorisierungs-Kette war dort tot.
  **Migration 25** trägt es nach, in einer neuen Version statt in der alten; die Falle
  steht jetzt in CLAUDE.md.
- **Übersicht/Kategorien:** die Detailtabelle liegt neben der Zeile statt darin — vorher
  schloss jeder Klick in die Tabelle die Kategorie wieder (Bubbling), und die Einfärbung
  der offenen Zeile legte sich als Rahmen um die Tabelle.
- **Inventar:** „davon da" misst gegen die Wiederbeschaffung statt gegen das rechnerische
  Soll, damit beide Balken eines Gegenstands denselben Maßstab haben; dazu eine Trennlinie
  zwischen den Gegenständen — zwei Balken je Posten sahen sonst aus wie vier Balken eines
  Postens.
- Einer geteilten Buchung ließ sich wieder eine Kategorie geben — genau der Zustand, den
  `buchungSplitten` ausschließt.

### Schema
Migrationen 19–25: Vertragserkennung und -zuordnung (19), Kategorie-Herkunft an der
Ist-Buchung (20), Klassifikator-Modell (21), Merkmalsausschlüsse (22), Kategorie am Vertrag
(23) samt Nachtrag (25), Kategorie-Festlegungen (24).

## [0.12.0] — 2026-08-16

Der Monatsausblick wird zum Einstieg, Verträge und Budgets schlagen sich selbst vor —
und die Planungsseite fliegt raus, weil sie das falsche Versprechen gab.

### Hinzugefügt
- **Monatsausblick** ganz oben in der Übersicht: drei Karten (laufender Monat + zwei
  Vorschauen), jede als Aufrechnung wie auf Papier — Einnahmen − Verträge − Budgets −
  Rücklagen = bleibt. Der laufende Monat trägt zwei Spalten (gebucht / geplant), die
  kommenden nur den Plan. Jede Zeile klappt auf und zeigt ihre Posten. **Einnahmen kommen
  aus Verträgen**, nicht aus einer Hochrechnung der Vergangenheit; fehlen sie, sagt die
  Karte das, statt eine Zahl zu erfinden.
- **Vertragsvorschläge.** `core/vertragErkennung` gruppiert gebuchte Zahlungen (Gläubiger-ID,
  sonst normalisierter Empfängername), leitet aus den Median-Abständen den Rhythmus ab und
  bietet Kandidaten im Verträge-Screen an; übernehmen füllt die Anlege-Maske vor, „kein
  Vertrag" merkt sich ein Merkzettel. Erkennt **beide Richtungen** (auch Gehalt) und liefert
  das Konto gleich mit. Am echten Bestand: 19 Kandidaten, davon 3 Einnahmen.
- **Budgetvorschläge.** Rahmen je Hauptkategorie = Median der Monatssummen **minus dem
  vertraglich gebundenen Teil**. Der Abzug ist der Inhalt: was ein Vertrag automatisch
  abbucht, steuert kein Budget. Kategorien, die fast nur aus Verträgen bestehen, bekommen
  deshalb gar keinen Vorschlag. Dazu die Schwankung (höchster Monat ÷ Median) — bei
  „Konsum & Lifestyle" steht dort ×23, und das sagt mehr als der Rahmen selbst.
- **Verträge in drei Ansichten:** Liste (frei sortierbar), Fälligkeit (was als Nächstes
  abgeht) und Turnus (nach Takt gruppiert). Dazu der **monatliche Rücklagenbedarf** —
  was die nicht-monatlichen Verträge pro Monat kosten, obwohl sie nicht abgehen.
- **Buchung auf mehrere Kategorien aufteilen** (S-7). Value Objects im Aggregat `IstBuchung`;
  der Ledger-Betrag bleibt eine Zeile, geteilt wird allein die Zuordnung. Alle Auswertungen
  laufen über `kategorieAnteile`.
- **Umbuchung aus einer bestehenden Buchung** (S-1): Gegenbein erzeugen, zwei vorhandene
  Buchungen nachträglich paaren, Paarung wieder lösen.
- **Buchungsdetails** statt nur „bearbeiten": Empfänger und Verwendungszweck (Join über
  `Umsatz.istbuchungId`), anklickbare Gegenbuchung, Herkunfts-Abschnitt (Quelle, Importlauf,
  native ID, Roh-Hash, Plan-Bezug). Aus der Übersicht heraus erreichbar.
- **Übersicht ausgebaut:** Monat direkt wählbar, Ø Ausgaben als Kennzahl, Abweichung eines
  Monats vom Zeitraum-Ø, Kategorien wahlweise einzeln oder zu **Hauptgruppen** gebündelt,
  Ø pro Monat je Kategorie, und drei Darstellungen (Fluss, Saldo, Tabelle) auf einer Fläche
  statt untereinander.
- **Inventar gleicht gegen ein echtes Konto ab.** Der Gegenstand nennt das Konto, auf dem
  seine Rücklage liegt; je Konto wird der reale Stand anteilig am Soll auf die Gegenstände
  verteilt, die darauf zeigen (Migration 17).
- **Alpha-Kennzeichen** in der Seitenleiste (`APP_STADIUM`), plus der Abschnitt „Stadium"
  in CLAUDE.md, der festhält, was in der Alpha erlaubt ist und wann die Freiheit endet.

### Geändert
- **Import liest xlsx statt CSV** — Finanzguru bietet nichts anderes mehr. Der Quellen-Port
  reicht jetzt rohe Bytes durch statt Text; die Encoding-Frage gehört zum Format. Eigener
  minimaler Leser (fflate zum Entpacken), kein SheetJS: dessen letzte npm-Fassung trägt zwei
  High-Advisories ohne Fix.
- **Budgets und Töpfe sind ein Bereich.** Zusammengelegt wurde die Oberfläche, NICHT das
  Modell: eine Budget-Ausgabe ist Aufwand, eine Topf-Einzahlung nicht. Dahinter laufen
  unverändert `budgetAnlegen` und `topfAnlegen`.
- **„Umschichtung" heißt in der Oberfläche „Sparen & Vorsorge"** — die letzte Stelle, an der
  ein Buchhaltungswort ungeglossart durchschlug. Der gespeicherte Enum-Wert bleibt.
- **Navigation geradegerückt:** „Übersicht" ist die Historie (was tatsächlich war) und der
  Startbildschirm.
- **Vertragsmaske gegliedert** in „Zahlung" (rechnet in die Planung) und „Vertragsdaten"
  (Laufzeit, Kündigung). Beginn und Fälligkeit haben jetzt eigene Felder.
- **Tabellen:** feste Zeilenhöhe, gekappte Zellinhalte (voller Text im `title`), Sprung auf
  erste/letzte Seite und direkte Seitenwahl, waagerecht scrollbarer Rahmen als Fangnetz.
- **Migrationen ohne Scheintransaktion.** Über tauri-plugin-sql landen `BEGIN`/`COMMIT`
  nicht auf derselben Verbindung (Pool, sqlx `max_connections: 10`). Statt einer Klammer,
  die wie Sicherheit aussieht, ist jetzt jedes Statement wiederholbar.
- **Werkzeuge:** Node 26 über `mise.toml` (CI zieht nach), TypeScript 7, vitest 4, vite 8,
  i18next 26 / react-i18next 17, @vitejs/plugin-react 6. `@types/node` explizit,
  `"types": ["node"]` in der tsconfig.

### Entfernt
- **Planung und Deckung.** Beide Screens, Szenarien, die Liquiditätsprojektion
  (`projiziereLiquiditaet`, `projiziereVerlauf`) und der zugehörige Port. Sie kommen
  irgendwann wieder, dann aber anders geschnitten — das bisherige Modell versprach eine
  Genauigkeit, die es nicht hielt.
- **Ersatz-Topf.** `TopfTyp` kennt nur noch `puffer` und `spartopf`. Das Inventar rechnet
  seine Rücklage selbst (`monatsRuecklage`, `sollRuecklage`), statt ein eigenes Sparvehikel
  zu führen; „ersetzt" bucht nichts mehr, es startet nur den Zyklus neu.
- **Schema-Altlasten** (Migration 18): `szenario`, `szenario_posten` und die drei
  Ersatz-Topf-Spalten an `topf`. Alle nachweislich leer, kein Datenverlust. Erste Migration,
  die wegnimmt — erlaubt durch das Alpha-Stadium, mit unveränderten Regeln darunter.

### Behoben
- **Budget-Verbrauch stand dauerhaft auf 0.** Budgets hängen an Hauptkategorien, gebucht
  wird auf deren Kindern — im gesamten Bestand traf keine einzige Ist-Buchung ihre
  Budget-Kategorie direkt. `budgetVerbrauch` zählt jetzt den Unterbaum; die Kategorienliste ist Pflichtparameter,
  damit man sie nicht vergessen kann.
- **Doppelzählung beim Import.** Finanzguru liefert gesplittete Buchungen zweimal — als
  Original UND zerlegt in Teilbuchung/Restbetrag. In der echten Datei kam auf jedes
  Original gut ein Teil; ohne Fix wäre deren Summe doppelt in den Saldo gelaufen.
- **`laeuft` rechnete über `ord`**, das einen Sortierschlüssel liefert und keinen Tageszähler
  — laufende Verträge landeten unter „beendet".
- **Gläubiger-ID ging beim Import verloren** (Migration 16); sie ist der präzisere Schlüssel
  für die Vertragserkennung als ein abgeschnittener Empfängername.
- **Vertragsbeginn verschob still den Zahlungstakt:** ein Feld hatte zwei Aufgaben
  (Fristenbasis und Startdatum der Zahlungsregel) — bei einem Jahresvertrag um bis zu elf Monate.
- **Fehlende i18n-Schlüssel** rendern den Pfad statt zu werfen; ein Test sammelt jetzt alle
  statisch lesbaren `t()`-Aufrufe und prüft sie gegen `i18n.exists()`. Ein zweiter verbietet
  sichtbare Texte als Literal.
- **Fast Refresh repariert** — `EinstellungenProvider` exportierte neben der Komponente auch
  Hooks, wodurch jede Änderung im UI-Baum einen vollen Reload auslöste (19 pro Dev-Session).
- Verwaiste Umsätze beim Löschen einer Umbuchung; `<Trans>`-Hervorhebungen ohne `key`
  (React-Warnung auf jedem Screen mit ausgezeichnetem Fließtext).

## [0.11.0] — 2026-06-22

Konto als Auszug, Tabellen-Komfort überall, und zwei Verhaltensänderungen am Import.

### Hinzugefügt
- **Konto-Auszug.** Statement-Ansicht je Konto mit prominentem realem Stand (Masthead);
  gebuchte Historie als Tabelle mit Pagination, Volltextsuche (Empfänger/Zweck) und
  Filtern nach **Art** (Einnahmen/Ausgaben/Umbuchungen, Segmented Control) und Kategorie.
  Importierte Zeilen zeigen den Empfänger statt des Füllworts „Buchung".
- **Konto per Klick wechseln** in der Konten-Übersicht (Tabelle, sortierbar).
- **Tabellen-Komfort generisch** in `DataTable`: opt-in Spalten-Sortierung und Pagination;
  genutzt in Historie, Verträgen, Budgets, Konten.
- **Historie-Detail als Inline-Akkordeon** (Einzelbuchungen klappen unter der Kategorie auf).

### Geändert
- **Umbuchungen werden beim Import gepaart** → verknüpfte Doppelbuchung (transferId +
  Gegenkonto), statt zweier einseitiger Umschichtungen wie in 0.10.0. Heuristik: Gegenbetrag
  + zwei eigene Konten + Buchungstag ≤ 3 Tage versetzt; ohne Partner Fallback auf einseitig.
- **Standardkategorien-Backfill:** fehlende Standardkategorien werden bei jedem Start
  ergänzt (idempotent), nicht mehr nur bei komplett leerer DB — so ziehen Taxonomie-
  Erweiterungen auf bestehenden DBs nach.
- Konto-Register: Sortierung entfernt (der laufende Saldo ist chronologisch); dafür mehr Filter.

### Behoben
- Historie-Lade-Race (Kategorien zu spät gesetzt → fälschlich „ohne Kategorie").
- Historie-Breite an die anderen Seiten angeglichen (`.screen`-Container).

## [0.10.0] — 2026-06-22

Großes Funktions-Release: Bankimport, Rückblick/Auswertungen, Buchungs-Bearbeitung,
Komfort für Listen & Tabellen.

### Hinzugefügt
- **Import (Finanzguru-CSV).** Modulare Quellen-Naht (`Quellenadapter`-Port + Registry) —
  weitere Formate/Apps lassen sich als eigenes Adapter-Objekt andocken, ohne Bestandscode
  zu ändern. Robustes CSV-Parsing (papaparse).
- **Konto-Zuordnung beim Import.** Quell-Konten werden per IBAN automatisch verknüpft oder
  mit vorausgefülltem Namen/Typ neu angelegt; neuer Kontotyp **Kreditkarte**.
- **Duplikaterkennung.** Native Buchungs-ID (exakt, gleiche Quelle) + Roh-Hash
  (quellenübergreifend) — identische Re-Importe bringen 0 neue Buchungen.
- **Review-Inbox.** Reversibler Entwurfs-Stapel: importierte Umsätze prüfen, je Zeile
  kategorisieren (Vorschläge aus dem Finanzguru-Remapping), nach Konto/Status filtern,
  Volltextsuche über Empfänger/Zweck, dann **verbuchen** ins Ledger.
- **Umbuchungen** (interne Übertragungen) werden erkannt und als Umschichtung gebucht,
  nicht als Ausgabe/Einnahme; sie verzerren Auswertungen nicht.
- **Historie (Rückblick).** Eigene Seite mit KPIs, echten Monatsflüssen (Einnahmen/Ausgaben)
  und realem Saldo-Verlauf; Zeitraum 12/24 Monate, Jahr, gesamt. Klick auf einen Monat →
  Kategorie-Aufschlüsselung; Klick auf eine Kategorie → Einzelbuchungen (Inline-Akkordeon).
- **Buchungen bearbeiten & entfernen** im Konto-Register (auch importierte; Löschen setzt den
  verknüpften Umsatz zurück in die Inbox, Import-Spur bleibt erhalten).
- **Listen & Tabellen.** Spalten-Sortierung (Klick auf Kopf) und Pagination in `DataTable`;
  Übersichtszahlen (KPIs) auf Inventar, Verträgen, Budgets und Töpfen; Pagination/„ältere
  anzeigen" im nun langen Konto-Register.

### Geändert
- Kategorie-Taxonomie (Standardkategorien) überarbeitet/erweitert.

### Bekannt / offen — Stand 0.10.0, inzwischen erledigt
Der Abschnitt bleibt stehen, weil ein Changelog festhaelt, was damals galt. Er ist keine
Liste offener Punkte mehr: Splits gibt es (`ist_buchung_aufteilung`), CAMT und FinTS
laufen ueber den Bankabruf, und die Kategorie-Erkennung ist ein trainiertes Modell.

- Split-Buchungen werden erkannt und gewarnt, aber noch nicht entzerrt (Doppelzählung vor
  produktivem Verbuchen prüfen).
- Plan/Ist-Auto-Matching, weitere Importquellen (CAMT/FinTS) und KI-Vorschläge stehen aus.

## [0.9.0] — Topf-Entnahme als Buchungssatz + Plan/Ist (ADR-0003)
Reale Topf-/Inventar-Stände, echte Entnahmen, Budget Plan/Ist über benanntes Gegenkonto.

## [0.8.0] — Ist „light": Konto-Register, Umbuchen, Reconciliation (ADR-0002)
Geplante Posten abhaken, realer Kontostand, verknüpfte Umbuchungen.

## [0.7.x] — Mehrwährung/i18n (ADR-0004), Stammdaten & Planung
Liquiditätsplaner, Verträge, Budgets, Inventar/Töpfe, Szenarien.

## [0.6.0] — Grundgerüst
Walking Skeleton, Stammdaten, hexagonaler TS-Kern, SQLite-Migrationskette.
