# CLAUDE.md — Moneymanager

Lokale Haushalts-Finanz-App (Tauri 2 + React + TS, hexagonaler portabler TS-Kern, SQLite lokal).

Diese Datei hält **Systemdesign**: was wir bauen, wo es liegt, nach welchen Regeln — und zu
jeder Regel den Grund, weil eine Regel ohne Grund am nächsten Randfall falsch angewendet
wird. Was einmal passiert ist (Vorfälle, Datenstände, einzelne Migrationen), gehört **nicht**
hierher, sondern in die Doku außerhalb des Repos. Maschinenspezifische Rezepte stehen in
`CLAUDE.local.md` (nicht versioniert).

## Orientierung

### Die App in elf Bereichen

Die Navigation steht in `adapters/ui/bausteine/AppShell.tsx` (Typ `ScreenId`, zwei
Gruppen: **Überblick** — was gilt und was war; **Verwaltung** — woher die Daten kommen und
wie sie sortiert werden), die Zuordnung zur Komponente in `App.tsx`. Der Überblick ist
nach Wichtigkeit sortiert (seit 2026-11-08); der Kontoauszug steht als **„Buchungen"** in
der Verwaltung — dorthin geht man, um zuzuordnen und abzuhaken, nicht um sich zu
informieren. Seine `ScreenId` heisst weiter `konten`: sie ist ein Schlüssel, kein Name —
sein UI-Ordner heisst `kontoauszug/` (unten).

Übersicht beantwortet „wie stehe ich **gerade** da", Analyse „wie war es über einen
**Zeitraum**" — diese Grenze ist beabsichtigt und entscheidet, wo Neues hingehört. Das
Depot ist das jüngste Beispiel: sein Stand steht in der Übersicht, sein Verlauf in der
Analyse, aus derselben Wertreihe. Was die Übersicht rechnet und zeigt, steht in
`src/adapters/ui/uebersicht/CLAUDE.md`.

**Vermögen** ist der elfte Bereich und zieht eine zweite Grenze: die Karte „Was da ist"
der Übersicht zeigt die KONTEN je Klasse und wem ihr Geld gehört; Vermögen zeigt alles,
was jemand besitzt und schuldet — auch was auf keinem Konto liegt —, und daraus das
Nettovermögen. Sein Verlauf steht im Bereich selbst und nicht in der Analyse: er ist die
Geschichte einer einzigen Zahl, und die Einträge, aus denen er entsteht, pflegt man
daneben. Regeln in `src/core/vermoegen/CLAUDE.md`.

**Rücklagen und Budgets** trennen nach dem, was der Nutzer meint. Ein **Budget** ist ein
Betrag je Monat für eine Kategorie — monatlich (der Rest verfällt zum Ersten) oder **mit
Übertrag** (der Rest geht in den nächsten Monat mit: Reparaturen, alles Unregelmässige).
Eine **Rücklage** legt für EINE Sache zurück, die noch kommt, und wird abgeschlossen: ein
Sparziel (Urlaub, ein Gerät) oder ein Wertverlust, der für eine Sache steht und dem die
Buchung ihres Kaufs gehört. Beide sind auch im Datenmodell getrennt: `budget` trägt beide
Arten von Budgets, `ruecklage` nur, was abgeschlossen wird. Das Budget mit Übertrag hat
zweimal die Seite gewechselt — bis Migration 81 war es ein „aufbauendes" Budget, von 81
bis 90 eine Rücklage, die weiterläuft (ADR-0006), seit Migration 90 ist es wieder ein
Budget mit eigener Rechnung. Die Regeln stehen in `src/core/ruecklagen/CLAUDE.md` und
`src/core/budgets/CLAUDE.md`.

### Die Schichten

```
adapters ──▶ application ──▶ core
src/adapters/     src/application/     src/core/
persistence/ ui/  Use-Cases + Ports    reine Domäne
import/ fints/    orchestriert, keine  kein IO, kein React,
                  Geschäftslogik       keine Uhr
```

| Schicht | Verzeichnis | darf importieren |
|---|---|---|
| **core** | `src/core/` | **nichts** (kein React, kein IO, keine Uhr) |
| **application** | `src/application/` | nur `core` |
| **adapters** | `src/adapters/` | `application`; `persistence/` zusätzlich `core` |
| **shell** | `src-tauri/` | — (lädt die Web-App, kennt die TS-Schichten nicht) |
| **shell** | `server/` | `src/`, aber nur Persistenz, Fassaden, Version und Spielstand (siehe unten); `src/` kennt `server/` nicht |

**Logisch getrennt — und seit dem Server auch physisch trennbar.** Die Hexagonal-Architektur
trennt Backend und Frontend im **Code**. Die Desktop-App läuft weiterhin als EIN Prozess:
`core`, `application`, `adapters/persistence` und die React-UI im selben Webview-Prozess,
kein eigener Backend-Prozess, keine API. „Kern" meint dort die Code-Mitte, kein separat
laufendes Backend.

**Daneben gibt es eine zweite Betriebsart: den Server ohne Fenster** (`server/`, siehe
`server/CLAUDE.md`). Er hält den Bestand in einem Container auf einem Raspberry Pi, erreichbar
nur über Tailscale; Desktop-App und Handy sind dann Fenster darauf, und der Bankabruf kann
nachts laufen, ohne dass ein Rechner offen steht. Das war die „neue Entscheidung", die für
echte Prozesstrennung verlangt war. Die Gründe:

- **Ein Abruf braucht jemanden, der zuhört.** Die Bank wird nur abgerufen, wenn ein Prozess
  läuft; auf einem Laptop ist das der Zufall, wann er offen ist. Ein Gerät, das immer läuft,
  macht aus „wenn ich dran denke" einen Zeitplan. Die Produktnummer der DK liefert der
  Server dafür nicht mit, der Betreiber trägt seine eigene ein (`server/CLAUDE.md`, „Die
  Produktnummer trägt der Betreiber ein").
- **Mehrere Fenster auf EINEN Bestand.** Eine Datei, die auf zwei Geräten liegt, hat zwei
  Wahrheiten; ein Bestand hinter einem Prozess hat eine.
- **Der Kern muss dafür nicht umgebaut werden.** Weil er schon ohne IO und ohne Uhr
  geschrieben ist und die Datenbank hinter einer Naht steht (`adapters/persistence/naht.ts`),
  ist der Server eine zweite Shell, kein zweites Programm. **Die Desktop-App bleibt allein
  lauffähig, wie sie ist** — der Server ist ein Zusatz, keine Voraussetzung.

**Die Oberfläche läuft in drei Formen:** in Tauri (Desktop-App), als Vorschau (Browser mit
Attrappe und Spielstand) und als **Fenster** (Browser, vom Server ausgeliefert, alle Aufrufe
über die Leitung); das Fenster wird ausdrücklich gewählt (eigener Bau, `server/CLAUDE.md`),
nie aus der fehlenden Tauri-Naht erraten.

**Was daraus folgt:** `server/` steht auf der Stufe von `src-tauri/` (eine Shell, kein
Bereich), kennt `src/` und wird von `src/` nicht gekannt; welche Teile von `src/` er ziehen
darf, hält `src/architektur.test.ts` („Der Server"). Die Prozessgrenze verläuft damit
zwischen Shell und Kern, nicht mitten durch ihn.

### Wie die Schichten innen gegliedert sind

Die Schicht steht oben, der Fachbereich darunter — dieselben Namen über alle drei Schichten,
damit ein Thema an drei Stellen gleich heißt.

Drei Regeln, wohin eine neue Datei gehört:

- **In den Bereichsordner**, wenn genau ein Bereich sie braucht — auch wenn sie „allgemein"
  aussieht.
- **Nach `ui/bausteine/`**, wenn **zwei oder mehr** Bereiche sie benutzen. Das ist gemessen,
  nicht geschätzt: ein Baustein, den nur ein Screen benutzt, ist ein Teil dieses Screens.
- **Nach `core/basis/`**, wenn sie ein Domänen-Primitiv ist, das quer durch alles geht —
  Geld, Datum, Währung, Zahlungsregel, Muster, Fehler, Region. Fachliches gehört auch im
  Kern in seinen Bereich.

Was **keinem** Bereich gehört, liegt direkt im Ordner der Schicht (`src/core/`,
`src/application/`, `src/adapters/ui/`): die Fassaden (`index.ts`,
`ports.ts`), der Start (`bootstrap.ts`) und die bewusst querliegenden Sichten
(`uebersicht.ts`, `analysesichten.ts`, `core/monatsausblick.ts`, `core/auswertung.ts`,
`core/einordnung.ts`, `core/ergebnis.ts`, `core/reichweite.ts`, `core/bericht.ts`,
`core/einrichtung.ts`, `core/zustaendigkeit.ts` — wer
einen Anteil trägt, Budget oder Rücklage —, `core/fortschreibung.ts`, die Form eines
Monats, die Budget und Rücklage beide schreiben, und `buchungsdetail.ts` mit
`einordnungssicht.ts`, was der Buchungsdialog über Verträge, Rücklagen und Budgets liest,
`importUebernehmen.ts`, das einen Dateiimport übernimmt und ihm dafür die
Kategorisierungskette hereinreicht, `aenderungsmeldung.ts`, die Form, in der jeder
Schreibaufruf sagt, was er in welchen Bereichen geändert hat, `core/liquiditaet.ts`, das Kontostand gegen die Last
der Budgets vorausrechnet, `core/geldJeWoche.ts` mit `geldwochensicht.ts`, dieselbe Vorschau
nach Wochen, `freiJeKonto.ts` in Kern und Anwendung, was je Konto nach Zurückgelegtem,
Verträgen und Budgets frei bleibt, die Seiten der neuen Oberfläche (`uebersichtsstand.ts`, `kommtNoch.ts`,
`monatsplan.ts` mit `core/monatsplanung.ts`,
`kontoseiten.ts`, `aufgabensicht.ts`, `buchungsblatt.ts`), und die Sichten des Kontoauszugs, `kontensichten.ts`,
`herkunftsicht.ts` und `kontobelegung.ts` der Anwendung, und `inboxsicht.ts`, die
Review-Inbox mit Dublettenverdacht und der Begründung eines Vorschlags) —
sie rechnen über mehrere Bereiche hinweg, und das ist ihre Aufgabe, kein Fehler. In `ui/` liegen aus demselben Grund
die bereichsübergreifenden Tests oben (`screens`, `interaktion`, `formulare`).

**Zwischen den Bereichen gibt es eine Rangfolge** (Modulgrenzen, seit 2026-11-17). Ein
Bereich kennt nur Bereiche UNTER sich, gleichrangige kennen sich nicht — in Kern,
Anwendung und Oberfläche, mit denselben Namen. Eine Stufe je Zeile statt einer Liste von
Paaren: so ist auch jedes Paar geregelt, zwischen dem es heute keinen Bezug gibt.

| Rang | Bereich | warum hier |
|---|---|---|
| 0 | `stammdaten` · `kategorien` (der Baum) · `zugang` · `sicherung` | Person, Kategorienbaum, Passphrase, Rotation der Sicherungen brauchen nichts Fachliches |
| 1 | `konten` | ein Konto braucht keine Buchung, nur einen Inhaber |
| 2 | `import` (der Beleg) | ein Beleg liegt auf einem Konto und braucht keine Buchung |
| 3 | `dubletten` · `fints` | vergleichen Belege bzw. holen sie und ordnen Bankkonten den eigenen zu |
| 4 | `buchung` · `depot` | die Buchung verweist auf ihren Beleg; das Depot übernimmt, was die Bank meldet |
| 5 | `vertraege` | ein Vertrag erkennt sich in Buchungen, eine Buchung braucht keinen Vertrag |
| 6 | `klassifikator` | die Kategorisierung wägt Vertrag gegen Modell ab und steht darüber |
| 7 | `ruecklagen` | eine Rücklage braucht Konto, Buchung und Vertrag (die Umbuchungsregel) |
| 8 | `budgets` | ein Budget zählt „ohne die Rücklage auf seiner Unterkategorie" und muss von ihr wissen |
| 9 | `vermoegen` (mit `vorsorge`) | sammelt Konten und Depots; Vorsorge rechnet mit dem Nettovermögen |
| 10 | `analyse` · `uebersicht` · `einstellungen` · `review` · `kontoauszug` · `kontenverwaltung` (die drei nur `ui/`) | Sichten ziehen zusammen, was darunter liegt, und niemand braucht sie |

Zwei Ordner zählen unter anderem Namen: `ui/training` ist `klassifikator` (siehe unten),
und `vorsorge` ist ein Teil von `vermoegen` — ein Bereich für die Regel, die Ordner bleiben
vorerst. **Das Training ist nicht der Kategorienbaum:** `kategorien` hält nur den Baum
(Standardkategorien, `kategorieAnlegen`, die Nachschlagekarten in
`core/kategorien/kategorie.ts`) und steht ganz unten; Training, Merkmale und die
Kategorisierungskette liegen in `klassifikator` und stehen über Buchung und Verträgen,
deren Zahlungsspuren sie lesen.

**Der Import kennt die Kategorisierungskette nicht, er bekommt sie hereingereicht.** Die
Kette fragt Verträge und das Modell, beide über dem Beleg. `umsaetzeUebernehmen` legt
deshalb nur die Form fest, in der es nach einem Vorschlag fragt (`UebernahmeDeps.vorschlag`),
und `vorschlagMitKatalog` baut daraus die Kette — zusammengesteckt direkt in
`src/application/` (`importUebernehmen.ts` für die Datei, `abrufAusfuehren.ts` für die
Bank). Hereingereicht und nicht nachträglich gesetzt, weil `istUmbuchung` nur an der
Rohzeile steht und weil ein zweiter Schreibgang allein scheitern könnte.

**Ein neuer Bereichsordner braucht einen Rang.** Jeder Ordner direkt unter `core/`,
`application/` und `adapters/ui/` steht in der Tabelle oder ausdrücklich als „kein
Bereich" (`basis`, `bausteine`); ein unbekannter Ordner macht den Test rot. Sonst liefe
ein neuer Bereich still ohne Regel.

**Bereichsübergreifende Dateien wägen ab, Bereiche dürfen das Ergebnis benutzen.** Was zwei
Bereiche gegeneinander ABWÄGT, gehört keinem von beiden, sondern direkt in den Ordner der
Schicht — so die Zuständigkeit (`core/zustaendigkeit.ts`: am selben Knoten gewinnt das
Budget). Was beide nur als FORM teilen, ebenso, wenn es kein Primitiv quer durch alles ist
(`fortschreibung.ts`). Bezüge eines Bereichs auf eine solche Datei sind deshalb erlaubt und
werden nicht verfolgt. Das ist eine bewusste Grenze der Regel: ein Weg Bereich →
bereichsübergreifende Datei → anderer Bereich bleibt für den Test unsichtbar. Er ist
gewollt, solange diese Datei wirklich abwägt — eine Datei, die nur dorthin zieht, um der Regel zu entgehen, findet die
Durchsicht, nicht der Test.

**Einzelne Paare gelten strenger.** Rücklagen kennen keine Budgets auch in ihren TEXTEN
nicht, und ebenso wenig in den Bausteinen, die sie benutzen (`MODULGRENZEN`). Daraus die
Regel, die für jedes so geführte Paar gilt: **ein Baustein trägt keinen Bereich in einen
anderen** — was ein Bereich nicht kennen darf, darf ein Baustein, den er benutzt, auch
nicht, weder einen Use-Case noch einen i18n-Schlüssel aus dessen Namensraum. Ein geteilter
Baustein hat seinen eigenen Namensraum (`verlaufChart.*`). Ebenso, was beide abwägt:
dass sich Rücklagen und Budgets einen Kontostand teilen, sagt die Kontobelegung mit
Texten unter `konten.belegung.*` — der Bereich Rücklagen zeigt den Satz, ohne ein Budget
zu kennen (`src/core/konten/CLAUDE.md`). Für die übrigen Paare prüft
das niemand, weil die i18n-Namensräume heute nicht den Ordnern folgen.

Ausführbar in `src/architektur.test.ts` („Modulgrenzen", „Rangfolge der Bereiche"): `RANG`
ist die Tabelle oben, geprüft wird jeder Bezug über alle drei Schichten — direkte Importe,
Namen über die Fassaden bis zu ihrer Herkunft, `dienste`-Aufrufe bis zum Use-Case.

**Die Altlast in `src/architektur.altlast.ts` ist leer**: jeder Bezug im Code folgt der
Rangfolge. Sie bleibt stehen, damit ein Ausnahmefall einen Ort hätte — je Bereichspaar mit
einem Satz, wie der Abbau aussieht; ein Eintrag ist eine Quelldatei mit ihrer Zieldatei,
und einer, der nichts mehr verletzt, macht den Test rot. Neue Einträge gehören nicht
hinein. Der Abbau war fast überall derselbe, und ein neuer Verstoss löst sich meist
genauso: ein Ordner trug zwei Ebenen (`konten` auch den Kontoauszug), und die obere
Hälfte zog direkt in den Ordner der Schicht, nach `bausteine/`, in ihren eigenen Bereich
oder in einen eigenen UI-Ordner auf der Stufe der Sichten — so wie der Buchungsdialog
nach `bausteine/`, das Training nach `klassifikator` und der Kontoauszug nach
`ui/kontoauszug/`.

Einige Namen weichen ab. Die ersten beiden, weil die OBERFLÄCHE der Navigation folgt und
nicht der Fachgliederung, der dritte, weil die Navigation einen Namen trägt, den die
Fachgliederung schon vergeben hat, der vierte, weil ein Reiter keinen Navigationsnamen hat:

- Der UI-Ordner heißt `training/`, weil die Navigation den Bereich so nennt (`ScreenId`);
  fachlich ist es dieselbe Sache wie `klassifikator/` in Kern und Anwendung.
- **`depot/` gibt es in `ui/` gar nicht.** Ein Depot ist kein Bereich, sondern etwas, das
  in zweien vorkommt: der Stand in der Übersicht (`ui/uebersicht/DepotKarte.tsx`), die
  Entwicklung in der Analyse (`ui/analyse/DepotAnsicht.tsx`). Kern und Anwendung haben
  ihren `depot/`-Ordner trotzdem — dort gliedert die Fachlichkeit, nicht das Menü.
- **Der Kontoauszug liegt in `ui/kontoauszug/`**, obwohl seine `ScreenId` `konten` heisst.
  `konten` ist in der Rangfolge das Konto selbst und steht auf Stufe 1; der Kontoauszug
  zeigt dazu Buchungen, Einordnung, Dubletten, Verträge und Depot und steht als Sicht auf
  Stufe 10. Unter dem Namen `konten` lägen beide Ebenen wieder in einem Ordner.
- **`ui/fints/` hat keine `ScreenId`.** Die Bankzugänge sind ein Reiter der
  Kontenverwaltung (`ui/kontenverwaltung/`, Stufe 10, weil sie Konten und Bankzugänge
  zeigt). Für sich brauchen sie nichts über dem Abruf und liegen deshalb unter dem Namen
  ihres Bereichs, auf seiner Stufe.

### Das Datenmodell

42 Tabellen, angelegt über `adapters/persistence/migrations.ts`. Welche heute leben, sagt
weder die Migrationskette (append-only, enthält auch Gedroppte) noch eine Übersicht — hier
ist sie. Die ausführbare Gegenprobe steht in `migrations.test.ts`: `ERWARTETE_TABELLEN`
prüft die Menge auf GLEICHHEIT, eine Tabelle zu viel oder zu wenig macht den Test rot:

- **Buchen:** `ist_buchung` · `ist_buchung_aufteilung` (Splits) · `buchung_journal`
  (was mit einer Buchung geschah) · `umsatz_roh` +
  `umsatz_verarbeitung` (die Importzeile, siehe `src/application/import/CLAUDE.md`) · `zahlungskonto` (mit Typ,
  Klasse UND `aktiv`, siehe `src/core/konten/CLAUDE.md`) ·
  `kontostand_anker` · `vormerkung` (was die Bank kennt und noch nicht gebucht hat,
  siehe `src/application/fints/CLAUDE.md`) · `import_lauf` · `dubletten_freigabe`
- **Ordnen:** `kategorie` · `budget` + `budget_betrag` + `budget_artwechsel` (das Budget,
  monatlich oder mit Übertrag, die Reihe seiner Beträge und, seit Migration 98, die Monate,
  ab denen es die Art wechselt, siehe `src/core/budgets/CLAUDE.md`) ·
  `vertrag` (samt seiner Zahlung, seit Migration 84, und dem Tag, an dem ihr Turnus
  zuletzt gewechselt hat, seit Migration 100) ·
  `vertrag_erkennung` ·
  `ruecklage` (was abgeschlossen wird — seit Migration 90 ohne die, die weiterlief) +
  `ruecklage_ausbuchung` + `ruecklage_rate` (die Reihe der freien Raten) +
  `ruecklage_zielaenderung` (Ziel und Endmonat, ab einem Monat geändert, seit Migration 102) +
  `ruecklage_zuordnung` (welche Rücklage einen Anteil trägt), siehe
  `src/core/ruecklagen/CLAUDE.md`
- **Erkennen:** `klassifikator_modell` · `merkmal_ausschluss` · `trainingslauf` (jedes
  Training mit Konfiguration, Kennzahlen und Vorhersagen, siehe
  `src/adapters/ui/training/CLAUDE.md`)
- **Bank:** `bankzugang` (samt Bankfähigkeitsprofil) · `bankkonto_zuordnung`
- **Besitzen:** `depot` · `depotwert` (Reihe der Stichtagswerte) · `depotposition` —
  Beobachtungen, keine Buchungen; siehe unten · `vermoegensgegenstand` +
  `vermoegenswert` (was auf keinem Konto liegt, als Reihe von Werten) · `verbindlichkeit`
  + `verbindlichkeit_stand` (Schulden, als Reihe von Restschulden) — dasselbe Muster,
  siehe `src/core/vermoegen/CLAUDE.md`
- **Vorsorgen:** `vorsorgeziel` + `vorsorgeziel_annahme` (die Reihe seiner Annahmen,
  gültig ab einem Monat — wie `budget_betrag`), siehe `src/core/vermoegen/CLAUDE.md`
- **Sonstiges:** `person` · `einstellung` · `geraet` (die am Server angemeldeten Geräte, seit
  Migration 92) · `geraet_passkey` (die Passkeys, mit denen sich ein Fenster am Server
  entsperrt, seit Migration 95; dazu `geraet.eingang`, siehe `server/CLAUDE.md`) ·
  `server_geheimnis` (was nur der Server hält, seit Migration 94: der Hash
  des Server-Passworts, seit Stufe 3b Produktnummer und PINs — die PIN nur dort, siehe
  `server/CLAUDE.md`) · `server_zeitplan` + `server_zeitplan_zugang` (Einstellung
  des täglichen Abrufs und sein Zustand je Zugang, seit Migration 96); die Desktop-App legt sie mit an und
  benutzt sie nicht, siehe `server/CLAUDE.md`

Gedroppt und nicht wiederzubeleben: `topf`, `szenario`, `szenario_posten` — aufgegangen in
den Budgets bzw. im Monatsausblick. Ebenso `umsatz`, aufgeteilt in die beiden folgenden,
und `vertrag_zuordnung`, aufgegangen in zwei Spalten der Buchung (siehe `src/core/vertraege/CLAUDE.md`). Dazu
`kategorie_festlegung` (Migration 64): „immer bei diesem Empfänger" war kein Schutz — eine
Handkorrektur ist über `kategorie_herkunft` ohnehin sicher —, sondern eine
VERALLGEMEINERUNG, und die soll das Modell leisten, über alle Merkmale statt über den
Empfänger allein. Die Begründung samt dem, was beim Wiedereinbau zu bedenken wäre, steht
im Kopf von `application/klassifikator/vorschlag.ts`. Und seit Migration 74 `kontogruppe` +
`kontogruppe_konto` — aufgegangen in der Kontoklasse (siehe unten). Und seit Migration 84
`zahlungsregel` — aufgegangen im Vertrag (siehe `src/core/vertraege/CLAUDE.md`); der Typ
`Zahlungsregel` lebt als Sicht weiter, die Tabelle nicht.

**Wer eine Tabelle droppt, streicht sie hier UND nennt sie unten — und zieht die Zahl in
der Zeile darüber mit.** Die Migrationskette ist append-only und deshalb keine Auskunft,
also gibt es keine zweite Stelle, an der ein Fehler in dieser Liste auffiele; eine falsche
Zahl fällt niemandem auf, solange die Liste darunter stimmt.

Was zu den einzelnen Tabellen gilt, steht beim Fachbereich — die Liste dazu unter *Die
Regeln je Schicht*.

### Einstieg

1. Diese Datei — vor allem *Invarianten, die beißen*.
2. `src/application/index.ts` — was die UI überhaupt sehen darf.
3. `src/adapters/dienste.ts` — wo Use-Cases und SQLite zusammenkommen; von dort führt
   jeder Faden weiter. **Die Oberfläche ruft nicht dort, sondern über die Tür
   `src/adapters/dienstzugang.ts`**: dieselben Namen, aber je Aufruf entscheidet sie, ob er
   lokal läuft oder über die Leitung zum Server geht (`server/CLAUDE.md`).
4. `src/architektur.test.ts` — Schicht- und Modulgrenzen als ausführbare Regel.

Jede Schicht trägt ihre eigene `CLAUDE.md` — sie lädt, sobald man dort arbeitet. Die
Übersicht steht unten unter *Die Regeln je Schicht*.

## Was die App nach draussen spricht

Eine lokale Finanz-App, die still mit fremden Servern redet, ist keine lokale Finanz-App.
Es gibt deshalb nur die Wege dieser Tabelle nach draussen:

| Weg | wann | abschaltbar |
|---|---|---|
| Bankabruf | nur wenn jemand ihn auslöst — auch der auf dem Server (Auftrag eines Geräts, Stufe 3c), derselbe Weg | entfällt (er IST die Handlung) |
| Update-Prüfung | beim Start, still | ja (`aktualisierungPruefen`) |
| Server | nur wenn eingetragen und eingeschaltet | ja (Karte Server) |
| Server-Abruf (nachts, vom Server) | nur über den Vermittler auf dem Server-Rechner, nur zu den Endpunkten der Bankenliste | der Abruf ist die Handlung; ohne Vermittler kommt der Container nirgends hin |
| sonst | — | — |

Die letzte Zeile ist leer, und das wird von `src/absicherung.test.ts` durchgesetzt. Die CSP,
die das absichert, steht in `src-tauri/CLAUDE.md`. **Zum Server geht nur, was der Nutzer in
der Karte „Server“ eingetragen und freigegeben hat**, und nur an eine Adresse im eigenen
Tailnet (`https://*.ts.net`) oder lokal; die Eingabe lehnt andere ab, die CSP sperrt sie.
Mit dem Schalter aus spricht die App nicht mit ihm, auch nicht „zur Probe": es gibt keine
Nachfrage im Hintergrund.

**Der Server ändert die Tabelle nicht, weil er nicht hinausspricht, sondern lauscht.** Sein
eigener Code öffnet keine ausgehende Verbindung, und `server/ausgang.test.ts` hält das fest
(kein `fetch`, kein `node:https`/`net`/`tls`, nur der Server von `node:http`). Seit Stufe 3c
ruft er bei der Bank ab — derselbe Weg wie der Bankabruf der App, eine Zeile, die in dieser
Tabelle schon steht — und die Prüfung ist bewusst für genau diesen Weg geöffnet: die Bibliothek
`lib-fints`, nur über `fintsAdapter.ts`, nur an einen Endpunkt der DK-Bankenliste, nur wenn ein
Gerät einen Auftrag startet oder der tägliche Abruf läuft (Stufe 3d). Auf dem Server-Rechner führt dieser Weg nur
über einen Vermittler, der dem Container Verbindungen zu den Endpunkten der Bankenliste
durchreicht und zu sonst nichts (`server/CLAUDE.md`, „Der Weg nach draussen (3e)“); der
Container selbst bleibt gesperrt.

**Ein Agent, der über `/mcp` liest, ändert die Tabelle ebenfalls nicht — aber seine Antworten
verlassen den Haushalt.** Der Server spricht auch dafür nicht hinaus (er lauscht, und
`server/ausgang.test.ts` prüft `server/mcp/` mit). Was ein Agent über `/mcp` liest — Beträge,
Kontostände, Empfänger und Verwendungszwecke —, geht jedoch an den Anbieter seines Modells,
und das ist ein Weg nach draussen, den die Tabelle oben nicht zeigt, weil ihn nicht die App
geht, sondern der Agent des Nutzers. **Entschieden am 2026-12-06 vom Eigentümer, für den
eigenen Agenten und nur lesend.** Ein Recht zum Schreiben (Buchen, Zuordnen, Anlegen) ist
eine eigene Entscheidung und kommt nicht über einen neuen Eintrag im Rechte-Katalog allein
dazu; die Regeln, der Katalog und die Werkzeuge stehen in `server/CLAUDE.md`.
**Ein Befund zum Abruf gehört in `ergebnis.warnungen`, nicht in `hinweise`.** Beide stehen
an `AbrufErgebnis`, aber `abrufAusfuehren` liest nur die erste (sie landet im
`AbrufBefund`); die zweite fällt dort ohne Meldung auf den Boden.

**Bis 2026-08-25 stimmte das nicht.** Die Schrift kam über ein `@import` von einem
Schriften-Dienst — ein Netzzugriff bei jedem Start, bei dem der Betreiber IP und Zeitpunkt
sieht. Die Behauptung im Skill `ausliefern`, die Update-Prüfung sei der erste ungefragte
Netzzugriff, war damit falsch. Sie ist es erst, seit die Schrift im Bündel liegt
(`@fontsource-variable/hanken-grotesk`).

## Stadium: 0.x, ohne eigenes Wort

Bis 0.30.0 hiess das Stadium **Alpha** und stand als Abzeichen neben der Version. Seit
0.30.0 (2026-11-13) steht dort nichts mehr: dass die App noch nicht stabil ist, sagt die 0
vorne in der Version, nach SemVer genau dafür da. Ein Wort daneben wiederholte das nur, und
„Beta" hätte mit den Vorabversionen um dasselbe Wort konkurriert. Ein Abzeichen trägt nur
noch eine Vorabversion („Vorab", `istVorabversion` in `src/version.ts`).

**Was am Stadium hing, war genau eine Regel, und die hat sich geändert: Migrationen
ÜBERFÜHREN, sie nehmen nicht mehr weg.** In der Alpha durften Tabellen und Spalten, die kein Code mehr
kennt, abgeräumt werden, und der Bestand galt als per Import wiederherstellbar. Beides gilt
nicht mehr: der Bestand ist schützenswert, und eine Migration, die eine Struktur ablöst,
trägt ihren Inhalt vorher in die neue. Abgeräumt wird danach nur, was nachweislich leer ist
— leer, weil überführt, oder leer, weil nie benutzt; geprüft in der Migration selbst, nicht
angenommen. Alle übrigen Migrationsregeln gelten unverändert.

**Vorabversionen heissen seit 0.30.0 `-pre.N`** (`v0.31.0-pre.1`), in der Oberfläche
„Vorab". Bis dahin hiessen sie `-beta.N`, und „Beta" klingt nach einem Reifegrad der
ganzen App, nicht nach „diese Fassung ist noch nicht für alle". Die
interne Release-Seite `beta-kanal` und der Einstellungsschlüssel `aktualisierungBeta`
behalten ihren Namen: die Adresse steckt fest in jeder installierten App, der Schlüssel
steht im Bestand. Einzelheiten im Skill `ausliefern`.

## Wo die Wahrheit liegt

Im Repo steht der lauffähige Code. Die fachliche Doku (DDD-Modell, ADRs, Design-System,
Glossar) wird **außerhalb** geführt und ist in einem Klon nicht vorhanden — Regeln hier
dürfen sich deshalb nicht auf sie stützen, sondern müssen für sich stehen.

## Branches

Jede Änderung — Feature, Bug, Doku — bekommt einen eigenen Branch und wird von dort per
`--no-ff` nach **`develop`** gemerged. `develop` ist der Sammelpunkt: dort parkt alles, bis
wir bewusst nach `main` durchreichen und pushen. Auf `main` wird nicht direkt gearbeitet;
`main` bleibt der Stand, der veröffentlicht ist.
Vor jedem Merge nach `develop`: `npm run typecheck` und `npm test` grün.

**Zwei Hooks setzen das durch** (siehe unten, „Die Hooks"): `pre-commit` weist einen
direkten Commit auf `develop` oder `main` ab, `prepare-commit-msg` lässt nach `main` nur
einen Merge aus `develop` zu. Merges per `--no-ff` laufen normal durch — Git ruft für sie
einen anderen Hook. Im Notfall: `--no-verify`.

**Ausser bei einem Merge mit Konflikten**, und das ist die Stelle, an der man es nicht
erwartet: der lässt sich nicht automatisch abschliessen, jemand tippt danach `git commit` —
und den ruft Git über `pre-commit`. Der Branch-Wächter sieht einen Commit auf `develop` und
weist ab, obwohl `MERGE_HEAD` daneben liegt. Der Weg ist `--no-verify`, nicht ein Umbau des
Merges: der Muster-Guard ist über dieselben vorgemerkten Änderungen bereits gelaufen, und
was er meldet, meldet er vor dieser Sperre.

**Beide Hooks sitzen auf dieser Maschine, und darin liegt ihre Grenze.** Ein Merge, der auf
GitHub passiert, fragt keinen von ihnen — der Wachposten fällt lautlos genau dort aus, wo
niemand ihn vermisst. Deshalb zielt auch **Dependabot auf `develop`** (`target-branch` in
`.github/dependabot.yml`, geprüft von `src/lieferkette.test.ts`): ohne diese Angabe legt es
seine Vorschläge gegen den Standardbranch an, und die liessen sich mit einem Klick nach
`main` zusammenführen. Es war einmal so, und man sieht es einem grünen Vorschlag nicht an.

## Die Hooks

Aktiv wird alles über **`git config core.hooksPath .githooks`** — einmal je Klon, sonst
greift keiner davon. Sie liegen im Repo, damit sie mitkommen und überprüfbar sind.

| Hook | prüft |
|---|---|
| `pre-commit` | Muster-Guard über das Vorgemerkte · kein direkter Commit auf `develop`/`main` |
| `commit-msg` | Muster-Guard über die Nachricht |
| `prepare-commit-msg` | nach `main` nur aus `develop` |
| `pre-push` | Wächter-Tests · Muster-Guard über Diff und Commit-Texte |

Der Branch-Wächter sitzt in `prepare-commit-msg` und **nicht** in `pre-merge-commit`, wo
man ihn zuerst sucht: dort gibt es `MERGE_HEAD` noch nicht, Git legt die Datei erst danach
an. Ein Hook, der dort nach der Merge-Quelle sucht, findet nichts und winkt durch — das ist
gemessen, nicht vermutet.

Jeder Hook lässt sich mit `--no-verify` umgehen. Das ist Absicht: ein Wächter, der keinen
Ausweg lässt, wird abgeschaltet statt umgangen, und dann ist er ganz weg.

## Befehle

```bash
npm run tauri dev   # Desktop-Fenster
npm run dev         # nur Frontend (ohne Tauri-Naht: weisse Seite, siehe `vorschau`)
npm run fenster:bauen # die Oberfläche fürs Handy (Fenster) nach dist-fenster/, ohne .env — Server liefert sie aus
npm run vorschau    # dasselbe MIT Attrappe und Spielstand, im Netz — fuer den Blick aufs Handy
npm test            # Vitest: Kern, Use-Cases, Repositories, UI, Schichtgrenzen
npm run test:rust   # die wenigen Rust-Tests der Shell (Dateirechte) — laufen NICHT in `npm test`
npm --prefix server ci && npm --prefix server test   # der Server: eigenes node_modules, eigene Tests —
                    # laufen NICHT in `npm test`; Bundle: `npm --prefix server run bauen`
npm run coverage    # dito + Coverage über das GESAMTE Projekt (Ziel: 90 %); wird ROT,
                    # wenn sie unter die Schwelle in vitest.config.ts fällt — so läuft die CI
npm run typecheck
npm run build       # tsc + vite build; die CI prüft dasselbe in zwei Schritten
npm run seed        # Spielstand neu schreiben (siehe src/testwerkzeug/CLAUDE.md)
npm run installieren # macOS: bauen und nach /Applications installieren
npm run server:lokal # der Entwicklungsserver in Docker (Image bauen, starten, mit Spielstand beim Anlegen)
npm run server:neu   # Container und Entwicklungs-Volume weg, frisch mit Spielstand starten
npm run server:aus   # den Entwicklungsserver anhalten (der Bestand bleibt)
npm run test:watch  # Vitest im Wachmodus — derselbe Bestand, laeuft nur nicht einmal durch
npm run bankenliste # die DK-Bankenliste neu erzeugen (Capabilities und Muster-Guard haengen dran)
npm run preview     # NICHT `vorschau`: liefert den fertigen BUILD aus, ohne Attrappe und
                    # ohne Spielstand. Wer die App ansehen will, nimmt `vorschau`.
```

Drei Dinge, die ein grüner Lauf verschweigt:

- **`cargo test --lib` verdeckt `dead_code`-Warnungen**, die der App-Build zeigt: was nur
  Tests benutzen, gilt dort als benutzt. Vor dem Commit einmal `cargo build --lib`.
- **Und `--lib` uebersieht `src/bin/`.** Dort liegt `bestandslesen`, und es benutzt
  dieselbe Datenbank-Naht wie die App. Beim Sprung auf sqlx 0.9 blieb es deshalb kaputt
  liegen, waehrend Bibliothek, Tests und Frontend gruen meldeten — gefunden erst, als
  jemand das Werkzeug wieder brauchte. Wer an der Naht arbeitet, baut
  **`cargo build --bins --lib`**.
- **`src/doku.test.ts` liest `git ls-files`.** Eine neue Datei, die in einer `CLAUDE.md`
  steht, muss **vor** dem Testlauf `git add`-ed sein — sonst meldet der Wächter einen
  toten Verweis auf etwas, das längst dasteht.

Node kommt über **mise** (`mise.toml`: node 26); die CI pinnt dieselbe Hauptversion getrennt
in `.github/workflows/ci.yml`, weil Actions die `mise.toml` nicht liest. Wer sie hier hebt,
hebt sie dort mit. Die Kommandozeilen für diese Maschine stehen in `CLAUDE.local.md`.

### In einem Worktree dauert der erste Start sonst Minuten

`src-tauri/target/` ist gitignoriert und existiert in einem frischen Worktree deshalb
**nicht** — `npm run tauri dev` baut dort alle Rust-Abhängigkeiten von null, obwohl der
fertige Cache im Hauptcheckout liegt. Wer ihn mitbenutzt, ist in Sekunden statt Minuten
oben:

```bash
CARGO_TARGET_DIR=<hauptcheckout>/src-tauri/target npm run tauri dev
```

Zwei Dinge dazu, die man wissen sollte: Cargo sperrt das Verzeichnis, ein paralleler Build
im Hauptcheckout **wartet** also (er scheitert nicht). Und weil beide Stände dieselben
Artefakte schreiben, kostet der Wechsel zwischen ihnen eine Neuübersetzung der geänderten
Kisten — immer noch ein Bruchteil eines Vollbaus.

**Die `.env` fehlt im Worktree ebenfalls** (gitignoriert). Die App startet ohne sie, der
Bankabruf ist dann gesperrt — dieselbe Falle wie beim Ausliefern, nur früher.

## Auslieferung: GitHub-Release, Update in der App

Ausgeliefert wird über ein GitHub-Release: ein Tag `v*` löst `.github/workflows/release.yml`
aus, die laufende App spielt das Update über ihren Updater ein. Wie das im Einzelnen geht —
Version heben, Changelog, Tag, Beta-Kanal, Signierung, die drei Plattformen —, steht im
Skill `ausliefern` (`.claude/skills/ausliefern/SKILL.md`). Drei Dinge gelten auch ohne ihn:

- **Der private Signaturschlüssel liegt ausserhalb des Repos** (`~/.moneymanager-schluessel/`)
  und ist **unersetzlich**: geht er verloren, kann keine installierte App je wieder ein
  Update annehmen — sie prüft gegen den öffentlichen Schlüssel, der in ihrem Bundle steckt.
- **Der Tag einer Vorabversion liegt auf `develop`**, der einer fertigen Fassung auf `main`:
  `main` bleibt der Stand, den alle haben.
- **Verschlüsselung und Sicherungen des Bestands** stehen in `src-tauri/CLAUDE.md`.

### Zwei Datenbestände, eine Zeile Unterschied

Die installierte App verwaltet echtes Geld; die Entwicklung soll frei rumprobieren können.
Beides auf derselben Datei geht nicht gut aus — eine Migration ist in der Entwicklung erst
ein Entwurf, der mehrmals läuft, bevor er stimmt, und ein Versuch, der schiefgeht, träfe dann den einzigen
Bestand, den es gibt. Die Trennung ist deshalb keine Bequemlichkeit, sondern die Grenze
zwischen „kaputt" und „weg".

| | Datei | wer sie öffnet |
|---|---|---|
| echt | `moneymanager.db` | die installierte App (`tauri build`) |
| Spielstand | `moneymanager-dev.db` | `npm run tauri dev` |

**Der Server hat dieselbe Trennung, und sie ist härter als eine Zeile Unterschied:**

| | Server | wer arbeitet damit |
|---|---|---|
| Entwicklung | Docker auf dem Entwicklungsrechner, **immer mit dem erfundenen Spielstand** (`npm run server:lokal`, Projekt `moneymanager-entwicklung`, Volume `moneymanager_entwicklung`) | `npm run tauri dev`, Claude Code (MCP) |
| Betrieb | der Raspberry Pi, später mit echten Daten | die ausgelieferte App und das Handy |

**Die Entwicklungs-App kann den Pi nicht erreichen — mechanisch, nicht per Disziplin.** In
einem Entwicklungs-Build (`import.meta.env.DEV`) nimmt `adresseTesten` nur `http://127.0.0.1`
und `http://localhost` an und lehnt `https://*.ts.net` mit einem eigenen Grund ab, und die
`devCsp` in `tauri.conf.json` lässt kein `*.ts.net` durch (`src/absicherung.test.ts` hält
beides fest). Der Grund: persönliche Daten sind schon einmal aus der Entwicklung nach aussen
gelangt (siehe „Echte Daten kommen in der Entwicklung nicht vor"), und sobald der Pi echte Daten
trägt, wäre jede Entwicklungs-App mit einer Adresse im Tailnet ein neuer Weg dorthin. Die
ausgelieferte App bleibt, wie sie ist. Das Entwicklungs-Volume trägt nie denselben Namen wie das
im Betrieb, damit kein Befehl für das eine das andere trifft. Der Schlüssel des Entwicklungsservers
liegt in `server/.lokal/` (gitignoriert, auch aus dem Docker-Kontext) und schützt nur den
Spielstand.

Entschieden wird das an genau einer Stelle:
`src/adapters/persistence/datenbankdatei.ts`. **Der Dateiname trennt, nicht der
Identifier** — der bestimmt zwar das Datenverzeichnis, aber auch die Identität der
installierten App: wer ihn anfasst, schickt sie in ein neues, leeres Verzeichnis, und der
echte Bestand sieht aus wie verschwunden. Beide Dateien liegen deshalb nebeneinander, und
die Rezepte aus `CLAUDE.local.md` finden auch die Spielkopie.

## Abläufe

Der Weg, der am häufigsten vorkommt, und der Punkt, an dem man sonst das Falsche tut.
Ausliefern steht im Skill `ausliefern`, das Neuschreiben des Spielstands in
`src/testwerkzeug/CLAUDE.md`.

### Eine Änderung machen

```
Branch von develop  →  npm run tauri dev  →  npm test && npm run typecheck  →  merge --no-ff
```

1. **Branch von `develop`.** Steht das Paket schon, gleich anlegen; ist das Bild noch
   unklar, erst arbeiten und den Branch nachziehen. Der `pre-commit`-Hook weist einen
   direkten Commit auf `develop` ohnehin ab.
2. **`npm run tauri dev`** — läuft auf dem **Spielstand**, nicht auf dem echten Bestand.
   Kaputtspielen ist hier folgenlos, und genau dafür ist er da.
3. **`npm test` und `npm run typecheck` grün**, bevor gemerged wird. Beides muss ohnehin,
   der Testlauf dauert Sekunden.
4. **`--no-ff` nach `develop`.** Dort parkt alles, bis bewusst nach `main` durchgereicht
   wird.

**Ein laufender Prozess beweist nichts.** Die App kommt auch hoch, wenn die Datenbank
nicht aufgeht — sie zeigt dann leere Screens, und im Log steht nichts. Der billige Beweis
ist die Tagessicherung: die von heute löschen, App starten, und wenn sie neu entsteht, ist
die Datenbank geöffnet und die Migrationen sind gelaufen. Dasselbe gilt für `pgrep` — dass
ein Prozess da ist, sagt über den Zustand dahinter nichts.

**Echte Daten kommen in der Entwicklung nicht vor, auch nicht als Probe** (seit
2026-09-30). Persönliche Daten sind schon einmal im öffentlichen Netz gelandet, und das zu
verhindern ist aufwendig: jeder Ablauf, der den echten Bestand in die Entwicklung holt, ist
ein weiterer Weg ins Repo. Eine einzelne Ausnahme (etwa `bestandslesen` für einen
konkreten Datenbug) gibt es nur benannt und im Einzelfall, **nie als Regel oder Rezept**.
Hier stand bis dahin das Gegenteil — wer am Schema arbeitet, prüfe gegen eine Lesekopie
des echten Bestands —, und seit der Verschlüsselung war es ohnehin nicht mehr ausführbar.

**Was das kostet, gehört dazugesagt:** Eine Migration kann an einem Widerspruch scheitern,
den nur der echte Bestand hat (verwaiste Verweise, über Monate angesammelt). Der
Spielstand ist frisch erzeugt und widerspruchsfrei, und ein grüner Testlauf gegen sql.js
hat so etwas schon einmal verschwiegen, weil dort die Fremdschlüssel aus sind. Vorbeugen
geht damit nicht mehr, zurück schon: die **Tagessicherung vor den Migrationen** ist das
Netz, `fremdschluesselPruefen` nach der Kette meldet den Widerspruch laut, und Migrationen
werden so geschrieben, dass sie ihn selbst aufräumen.

## Mitgelieferte Skills

`.claude/skills/` — Wissen, das zum Projekt gehört, aber in keine Quelldatei passt. Es
lädt automatisch, sobald das Thema aufkommt.

| Skill | worum es geht |
|---|---|
| `lib-fints` | die Bibliothek hinter dem Bankabruf: Ablauf, Datenformen, Bankparameter und die Fallen, die sonst Stunden kosten |
| `ausliefern` | Version, Changelog, Tag, Release-Workflow, Beta-Kanal, Updater, Signierung, Plattformen |
| `exporte` | die beiden Exporte, ihre Zusicherungen, der Konfigurationsimport |
| `abhaengigkeiten` | die Lieferkette: Advisories, Install-Skripte, Dependabot, Pins |

**Nicht verwechseln:** `agent/moneymanager/` ist ebenfalls ein Skill samt Plugin, aber fürs
BENUTZEN der App durch einen Agenten (lesen über `/mcp`, siehe `server/CLAUDE.md`), nicht
fürs Entwickeln. Er lädt nur dort, wo jemand das Plugin einbindet, und gehört deshalb nicht
nach `.claude/skills/`.

Der `lib-fints`-Skill lag bis 2026-08-21 nur im Benutzerverzeichnis und stand damit
niemandem sonst zur Verfügung. Er beschreibt beide Stände — den npm-Release und den Fork,
auf den `package.json` zeigt —, weil zwei der dort beschriebenen Fallen nur im ersten
gelten. Beim Verschieben ins öffentliche Repo wurden seine Beispielwerte anonymisiert;
sie stammten aus einem echten Mitschnitt, und **kein Wächter hätte das gefunden** — eine
Kontonummer aus dem Protokoll steht in dieser Form in keiner Tabelle.

## Die Regeln je Schicht

Sie stehen dort, wo man sie beim Schreiben liest — diese Datei zeigt nur, was es gibt:

| Datei | worum es geht |
|---|---|
| `src/CLAUDE.md` | gilt für allen Code: deutsche Bezeichner, kein Linter, Testdaten |
| `src/core/CLAUDE.md` | Geld als Integer Cent, Datum, Charakter, Kontostands-Anker |
| `src/application/CLAUDE.md` | Use-Cases orchestrieren, `istCent()` an der Grenze, Ports |
| `src/adapters/persistence/CLAUDE.md` | Migrationen (forward-only, je eine Transaktion) |
| `src/adapters/ui/CLAUDE.md` | wie hier gebaut wird, was wo liegt, der Bausteinkatalog; `useGeld`, i18n, Screen-Tests, Base UI |
| `src/adapters/ui/bausteine/CLAUDE.md` | was geteilt wird und was nicht |
| `src/adapters/ui/neu/CLAUDE.md` | die neue Oberfläche: Rahmen, Schalter, wie ein Bereich eingetragen wird, ihre Bausteine |
| `src/core/buchung/CLAUDE.md` | Vorzeichen und Charakter, Umbuchungen erkennen |
| `src/core/konten/CLAUDE.md` | Kontobelegung, Stilllegen und Löschen, Liquiditätsvorschau |
| `src/core/budgets/CLAUDE.md` | die zwei Arten (monatlich, mit Übertrag), `budgetrelevant`, die Reihe der Budgetbeträge |
| `src/core/ruecklagen/CLAUDE.md` | die zwei Formen einer Rücklage, der Rücklagenfluss |
| `src/core/vermoegen/CLAUDE.md` | Beobachtung statt Buchung, was das Nettovermögen zählt, was `aktiv` dort heisst |
| `src/core/vertraege/CLAUDE.md` | Zuordnung und Herkunft, Merkmale und Fälligkeitsfenster, Umbuchungsverträge |
| `src/application/import/CLAUDE.md` | Beleg und Verarbeitung, mehrere Belege je Zahlung |
| `src/application/fints/CLAUDE.md` | Vormerkungen |
| `src/application/buchung/CLAUDE.md` | wie weit die App den GoBD folgt, das Journal |
| `src/adapters/ui/uebersicht/CLAUDE.md` | was die Übersicht rechnet und zeigt |
| `src/adapters/ui/training/CLAUDE.md` | das Training als Werkbank |
| `src-tauri/CLAUDE.md` | CSP, Verschlüsselung, Sicherungen |
| `server/CLAUDE.md` | der Server ohne Fenster: was er kann und was nicht, Schlüssel, Warteschlange, Image |
| `scripts/CLAUDE.md` | der Muster-Guard und was er nicht kann |
| `src/testwerkzeug/CLAUDE.md` | wann der Spielstand neu geschrieben wird |

Was überall gilt, steht deshalb hier:

- **Geld ist Integer Cent, nie Float** — formatiert über `useGeld()` (UI) bzw.
  `geldFormatieren` (Kern), nie mit eigenem `toFixed`. Minus ist U+2212.
- **Die UI kennt nur `application/`** — weder `core/` noch die Persistenz. Was AUSWÄHLT oder
  RECHNET, liegt hinter einem Use-Case, auch beim reinen Lesen, und der Use-Case liefert das
  Ergebnis, nicht die Basis dafür: die Oberfläche zeigt nur an (`src/adapters/ui/CLAUDE.md`).
- **Der Datenbankzugang läuft über eigene Kommandos**, nicht über `tauri-plugin-sql`
  (abgelöst 2026-08-26). Der Grund ist `PRAGMA key`: es gilt pro Verbindung, und über den
  Pool des Plugins erwischte es eine beliebige — gemessen in `src-tauri/src/krypto.rs`.
  Der eigene Pool (`src-tauri/src/datenbank.rs`) setzt den Schlüssel in den
  Verbindungsoptionen, damit bekommt ihn jede Verbindung, die je entsteht. **Nach oben
  ist die Naht dieselbe geblieben** (`select`, `execute`); kein Repository musste dafür
  angefasst werden. Nebengewinn: `sql:allow-execute` ist aus den Capabilities gefallen.
- **Migrationen sind forward-only und append-only.** Jede läuft in einer Transaktion
  (`src/adapters/persistence/CLAUDE.md`); bricht sie ab, ist nichts von ihr geschehen.
- **Kein Wert aus dem echten Bestand ins Repo** (unten ausführlich).
- **Ein abgerufenes Depot ist kein Konto.** Ein `zahlungskonto` hat einen Anfangsbestand
  und Buchungen, aus denen sich sein Stand ergibt; ändert sich der Stand, ist etwas
  geflossen. Ein von der Bank gemeldetes Depot hat nur Beobachtungen zu Stichtagen — sein
  Wert ändert sich täglich, ohne dass etwas passiert wäre. Es liegt deshalb in eigenen
  Tabellen (`depot`, `depotwert`, `depotposition`), hat keinen Saldo und taucht in keiner
  Kontenliste auf.

- **Typ und Klasse eines Kontos beantworten verschiedene Fragen.** Der `Kontotyp` sagt, WAS
  ein Konto ist (Giro, Tagesgeld, Depot) — ein Etikett ohne Wirkung auf die Rechnung. Die
  `Kontoklasse` sagt, WOFÜR es da ist (`liquide`, `ruecklage`, `vorsorge`), und daran hängt
  genau eine Rechnung: nur `liquide` zählt zu den liquiden Mitteln. Beides deckt sich nicht,
  und deshalb sind es zwei Felder — dasselbe Tagesgeldkonto kann Alltagsreserve oder
  zweckgebundene Rücklage sein, ohne dass sich sein Typ ändert.

  Wer die Klassen erweitert (`KONTOKLASSEN` in `core/konten/konto.ts`), muss für jeden neuen
  Wert entscheiden, ob er verfügbar ist — und ob er als Rücklage zählt (unten).

  **`aktiv` ist die dritte Frage und wieder eine andere:** ob das Konto noch GEFÜHRT wird.
  Typ und Klasse beschreiben, was es ist und wofür — `aktiv` nur, ob man damit noch etwas
  tun kann. Es entscheidet deshalb keine einzige Summe über die Vergangenheit; siehe
  „Ein Konto stilllegen" in `src/core/konten/CLAUDE.md`.

- **Die Klasse ist das EINE Feld für „wofür ist dieses Konto da".** Bis 2026-09-22 stand
  daneben eine frei benannte `Kontogruppe` — eine Sicht, die nichts entschied, während die
  Klasse über die liquiden Mittel entscheidet. Zwei Felder auf dieselbe Frage, und nur
  eines galt: gepflegt wurden beide, und beim ersten Widerspruch hätte niemand sagen
  können, welches gemeint war. Die Gruppen sind deshalb weg (Migration 74), die Klasse
  trägt dafür fünf Werte statt drei — `liquide`, `ruecklage`, `vorsorge`, `sparen`,
  `investment`, benannt in `i18n.ts` unter `einstellungen.konto.klasse`.

  **Was dabei nicht mehr geht, gehört benannt:** ein Konto lag in beliebig vielen Gruppen
  und liegt in genau einer Klasse. Ein Bargeldbestand, der zu „Lebenshaltung" UND zum
  „Urlaubstopf" gehörte, ist so nicht mehr abzubilden. Wer Konten wieder frei bündeln
  will, baut dafür etwas Neues — und es darf dann, wie die Gruppe, **nichts** entscheiden;
  sonst stehen wieder zwei Felder da, die dasselbe verschieden sagen.

  **Gerechnet wird über ZWEI Grenzen, seit 2026-11-08.** `istLiquide` fragt
  `=== "liquide"` und entscheidet über die liquiden Mittel. `istRuecklagenkonto` fragt
  `=== "ruecklage"` und entscheidet, welche Konten der Bereich Rücklagen als
  Rücklagenkonten zählt (Eingänge, Tacho) — zusammen mit den Konten, denen eine Rücklage
  zugeordnet ist (`ruecklagenKonten`), denn die Zuordnung ist die genauere Aussage.
  Vorsorge, Sparen und Investment sind für jede Rechnung weiterhin dasselbe. Die
  Monatskarten hingen einen Tag lang auch an dieser Grenze und tun es seit 2026-11-09
  nicht mehr: dort fällt jede Umbuchung zwischen erfassten Konten heraus. Wer eine dritte
  Grenze zieht, ändert wieder die Bedeutung des Feldes und schreibt es hierher.

  **Seit 2026-11-15 gibt es die dritte:** `istVorsorgekonto` fragt nach `vorsorge` oder
  `investment` und entscheidet, ob eine Umbuchung auf das Konto in der Ergebnisrechnung
  als Vorsorge zählt (`core/einordnung.ts`). `sparen` gehört nicht dazu — Geld ohne Zweck
  beiseitezulegen ist Überschuss, keine Verpflichtung. Damit sind Vorsorge und Investment
  für diese eine Rechnung dasselbe, und Sparen ist die einzige Klasse ohne eigene Grenze.

  Was für jede Auswahl von Konten gilt: **Saldo und Buchungen filtern mit derselben
  Liste.** Sonst zeigt ein Verlauf einen Stand, den es nie gab.

  **Saldo und Buchungen gehören dabei zusammen.** `istMonatsverlauf` bildet seinen Sockel aus
  `liquideMittel` und lässt Buchungen darüberlaufen. Nimmt man den Saldo eines Kontos heraus
  und seine Buchungen nicht, zeigt der Verlauf einen Stand, den es nie gab — beide Seiten
  filtern deshalb mit derselben Regel (`istLiquide`). Festgehalten in
  `core/konten/konto.test.ts` und `core/buchung/historie.test.ts`.

Ausführbar geprüft wird das in `src/architektur.test.ts` (Schicht- und Modulgrenzen),
`src/doku.test.ts` (Verweise) und `src/privatsphaere.test.ts` (IBANs echter Banken).

## Nichts aus dem echten Bestand ins Repo

Das Repo ist **öffentlich**. Kein Wert aus der echten Datenbank gehört hinein — keine IBAN,
kein Empfänger, kein Betrag, kein Kontostand, keine Buchungszahl. Und zwar nicht nur in
Tests: auch nicht in Kommentaren, in dieser Datei, im Changelog und **nicht in
Commit-Texten**. „Am echten Bestand gemessen" ist die überzeugendste Begründung, und die Zahl
dazu wirkt am überzeugendsten — genau deshalb rutscht sie mit. Die Aussage trägt auch ohne
den Beleg: „ein überschrittener Rahmen" statt des Betrags.

Die ausführlichen Regeln für Testdaten (anonymisieren statt ersetzen, Namen je Testfall,
IBANs mit nicht existierender BLZ) stehen in **`src/CLAUDE.md`**, weil man sie dort liest, wo
man sie braucht.

### Keine Zahlen aus dem Bestand in Prosa — auch keine harmlosen

In **Kommentaren, Markdown-Dateien und Commit-Nachrichten** steht keine Zahl, die am echten
Bestand gemessen wurde. Nicht nur die offensichtlich privaten (Beträge, Kontostände),
sondern auch die scheinbar harmlosen: Buchungszahlen, Trefferquoten, „93 von 738 geprüften
Zahlungen", „1060-mal vorgekommen", Laufzeiten mit Beispielzahl.

Zwei Gründe, und der zweite wiegt schwerer als erwartet:

**Sie verraten etwas.** Wie viele Buchungen jemand hat, über wie viele Jahre, wie oft er
irgendwo einkauft — daraus lässt sich ableiten, auch ohne einen Betrag. Und eine Zahl ist
das, was am ehesten mitrutscht: „am echten Bestand gemessen" ist die überzeugendste
Begründung, und der Beleg dazu wirkt am überzeugendsten.

**Sie werden zu Lügen.** Ein Kommentar mit „137 ms über 3689 Beispiele" ist beim nächsten
Import falsch und bleibt es. Wer ihn dann liest, glaubt einer Messung, die nie wieder
stimmt. Eine Aussage ohne Zahl altert nicht: „in Millisekunden neu gerechnet" gilt weiter.

**Was bleibt:** Rechenbeispiele und Kapazitätsabschätzungen, die keine Messung sind — „bei
2000 Merkmalen × 50 Kategorien wären das 100.000 Zeilen" beschreibt eine Konstruktion, kein
Konto. Sie altern auch nicht.

**Was an ihre Stelle tritt:** die Aussage selbst. „Keine einzige Buchung traf ihre
Budget-Kategorie direkt" ist stärker als „0 von 5207". „Ein nennenswerter Teil der Zeilen"
reicht, wo es auf die Größenordnung ankommt. Wo die genaue Zahl wirklich zählt, gehört sie
in die Doku außerhalb des Repos.

Der Muster-Guard (`scripts/CLAUDE.md`) findet davon nur die Beträge. Der Rest ist Handarbeit — dieselbe Art wie
bei Regel 2 und 3 der Testdaten.

## Sprache

Deutsch, Anrede „du", keine Emoji. Fachlich streng innen, alltagstauglich außen: das
Datenmodell nutzt die präzisen Rechnungswesen-Begriffe, die Oberfläche erklärt sie.

Texte liegen in `src/i18n/i18n.ts` (de und en); die Fallstricke beim Ändern stehen in
`src/adapters/ui/CLAUDE.md`.

Verbindlich ist der Bestand in `src/i18n/i18n.ts`. Ein älteres Glossar aus dem
Design-System schreibt UI-Wörter vor („Spartopf", „Puffer", „Ansparrate"), die aus der
Töpfe-Zeit stammen und heute nirgends mehr vorkommen — es beschreibt einen überholten Stand
und ist keine Quelle mehr. Was an seine Stelle tritt, ist offen.

## Build-Stolpersteine

- **Nach dem Verschieben des Repos baut `tauri dev` nicht mehr.** Die Build-Skripte von
  Tauri und seinen Plugins schreiben ABSOLUTE Pfade in ihre Ausgabe unter
  `src-tauri/target/debug/build/`, und Cargo führt sie nicht neu aus, nur weil das
  Verzeichnis woanders liegt. Die Meldung zeigt auf den alten Ort und klingt nach einer
  fehlenden Datei: „failed to read plugin permissions: failed to read file '…/app_hide.toml'".
  Abhilfe: die betroffenen Kisten gezielt abräumen statt alles —
  `grep -rl <alter-pfad> src-tauri/target/debug/build/*/output` nennt sie, dann je
  `cargo clean -p <kiste>`. Auf macOS fällt ein Umzug, der nur die Gross-/Kleinschreibung
  ändert, nicht auf; einer, der eine Ebene einzieht, schon.
- **Ein Patch in `node_modules/<paket>/dist` erreicht die laufende App NICHT.** Vite
  serviert `node_modules/.vite/deps/<paket>.js` mit `immutable`-Caching und bündelt nur
  neu, wenn sich Lockfile oder Config ändern — nicht bei geändertem Paketinhalt. Wer eine
  Abhängigkeit zur Diagnose markiert: `rm -rf node_modules/.vite`, dann neu starten.
  Gemessen an `lib-fints`; der WebView nimmt sonst wortlos seine alte Kopie.
- **Der erste Rust-Build nach einem frischen Klon dauert länger als früher.** Seit
  SQLCipher im Baum ist (`libsqlite3-sys` mit `bundled-sqlcipher-vendored-openssl`), wird
  OpenSSL mitgebaut. Danach liegt es im Cache und die Sache ist erledigt. `-vendored-`
  ist Absicht: sonst müsste OpenSSL aus dem System kommen, und dort ist es auf einem
  frischen Rechner und in einem CI-Läufer nicht.
- **cargo-deny vor `cargo update`:** ein gezieltes `cargo update -p <kiste>` ist der Weg,
  eine Meldung zu beheben — es hebt die Kiste und nur das, was sie zwingend mitzieht.
  Blind über den ganzen Baum bewegt es Dutzende Kisten, die niemand angesehen hat, und
  eine Meldung lässt sich danach keiner Ursache mehr zuordnen. Danach `npm run test:rust`.
- **Eine Freigabe in `deny.toml` ist eine Wiedervorlage, kein Abschluss.** Es gibt zwei
  Sorten, und nur eine meldet sich selbst: verschwindet die betroffene Kiste aus dem Baum,
  nennt cargo-deny die Freigabe unnötig. Bleibt die Kiste und erscheint nur eine
  gepatchte Fassung, **sagt niemand etwas** — die Freigabe trifft weiter zu, der Lauf
  bleibt grün, und die Lücke bleibt mit ihm. Wer eine Rust-Abhängigkeit hebt, geht deshalb
  die `ignore`-Liste durch und prüft jede Zeile, die mit `WIEDERVORLAGE` markiert ist,
  gegen ihr Advisory. Wer eine solche Freigabe neu einträgt, schreibt die Bedingung
  daneben, unter der sie fällt.
- **Rust- und JS-Seite von Tauri heben zusammen.** Die CLI verlangt dieselbe Haupt- und
  Nebenversion zwischen einer Kiste und ihrem npm-Paket (`tauri` ↔ `@tauri-apps/api`,
  `tauri-plugin-updater` ↔ `@tauri-apps/plugin-updater` usw.) und bricht den Build sonst
  ab („Found version mismatched Tauri packages"). `--ignore-version-mismatches` schaltet
  das ab und ist nicht der Weg: dann reden zwei Fassungen derselben Schnittstelle
  miteinander. Wer eine Seite hebt, hebt die andere im selben Branch, gezielt mit
  `npm install <paket>@<version>`.
- **`brotli` ist nicht mehr gepinnt.** Unter Tauri 2.11 zog `brotli 8.0.3` über
  `alloc-stdlib 0.2.3` ein `alloc-no-stdlib 3.0.0`, nutzte selbst aber 2.0.4 — zwei
  Fassungen desselben Traits, und der Build brach ab („`StandardAlloc` implementiert
  `Allocator` nicht"). Dagegen stand `alloc-stdlib = 0.2.2` fest im Lockfile. Seit Tauri
  2.12 kommt `brotli 9`, und das bindet `alloc-stdlib 0.3` und `alloc-no-stdlib 3` selbst
  in zueinander passenden Fassungen; der Pin hat keinen Gegenstand mehr. Taucht der
  Fehler wieder auf, steht in `Cargo.lock` mehr als ein `alloc-no-stdlib` — dort zuerst
  nachsehen.
