# `ui/neu/` — die neue Oberfläche

Eine Oberfläche für Handy und Rechner, vom Handy her gebaut, so einfach wie möglich. Sie
steht neben der alten, bis alle Bereiche da sind. Was in `../CLAUDE.md` über Grenzen, Laden,
Base UI, Geld, Datum und Texte steht, gilt hier unverändert; hier steht nur, was dazukommt.

## Warum ein Ordner in `ui/` und nicht daneben

Die Wächter der Oberfläche laufen über alles unter `ui/` (Schichten, Bedienteile,
Schriftgrössen, Tokens). Ein Ordner neben `ui/` wäre eine Schicht, die keiner von ihnen
kennt. Die Bereiche liegen darunter mit **denselben Namen** wie überall (`neu/budgets/`,
`neu/vertraege/`), und `src/architektur.test.ts` liest `neu/` als zweite Ebene: `neu/budgets`
IST `budgets`, mit seinem Rang und seinen Grenzen.

Drei Namen weichen ab, weil die Rangfolge sie schon vergeben hat: „Zu erledigen" gehört nach
`neu/review/`, „Konten" nach `neu/kontoauszug/` (beide zeigen, was über dem Konto liegt, und
stehen auf der Stufe der Sichten), die Vorsorge nach `neu/vorsorge/` (zählt als `vermoegen`).

Was mehrere Sichten vom Konto und von der Bank zeigen, liegt unter ihnen, mit dem Rang der
Sache: `neu/konten/` (anlegen, ändern, stilllegen, löschen), `neu/import/` (Datei einlesen),
`neu/fints/` (Bank verbinden, prüfen, abrufen). Konten, Übersicht, „Zu erledigen" und
Einstellungen öffnen dieselben Blätter.

Dazu gelten vier Grenzen, geprüft unter „Die neue Oberfläche":

- **Die alte kennt die neue nicht**, und **die neue nimmt von der alten nur
  `ui/bausteine/`**, keinen Bildschirm. Die alte soll sich löschen lassen, ohne dass hier
  etwas fehlt.
- **Kein Bereich und kein Baustein kennt den Rahmen** (die Dateien direkt in `neu/`). Der
  Rahmen kennt über die Registrierung jeden Bereich; wer ihn importierte, erreichte darüber
  alle anderen, an der Rangfolge vorbei. Was ein Bereich vom Rahmen braucht, holt er mit
  `useRahmen()` aus `bausteine/rahmenKontext.ts`.
- **Texte stehen unter `neu.…`**, je Bereich unter seinem Namen (`neu.budgets.…`), nie im
  Namensraum der alten: der geht mit ihr. Die Grenze Rücklagen/Budgets gilt auch dort.

## Der Schalter

`ui/bausteine/oberflaechenwahl.ts`, je Gerät im `localStorage`, Vorgabe alt. Scheitert das
Speichern, gilt die Wahl bis zum nächsten Start. Hin geht es in den alten Einstellungen
(„Über die App"), zurück am Handy unter „Mehr", sonst unten in der Leiste. Die Weiche
steht in `App.tsx` HINTER dem Tor (Passphrase, Passkey, Serverstörung, Zeitsperre): das Tor
gibt es einmal, und keine der beiden Oberflächen kennt es. Sperren kann ein Bereich über
`useRahmen().sperren`.

**Ein noch nicht gebauter Bereich sagt das und öffnet denselben in der alten** — nur zu
Besuch: die Wahl des Geräts bleibt, und darüber steht der Weg zurück (`AlterBesuch.tsx`).

## Einen Bereich eintragen

`bereiche.tsx` ist die ganze Registrierung. Wer eine Seite gebaut hat, trägt sie dort ein:

```tsx
import { VertraegeStand } from "./vertraege/VertraegeStand";
// …
seiten: [{ ...STAND, Seite: VertraegeStand }, DETAILS],
```

Seitenwahl, Navigation, Zurück und das Laden beim Besuch folgen daraus. Eine Seite ist eine
Komponente ohne Angaben; sie holt ihre Daten selbst und zeichnet nur Bausteine:

```tsx
export function VertraegeStand() {
  const { oeffnen } = useRahmen();
  const { stand, nochmal } = useFrisch(() => vertraegestand(heute()), "stand", HAENGT_AM_GELD);
  return <Geladenes stand={stand} onNochmal={nochmal}>{(s) => …}</Geladenes>;
}
```

`useFrisch` (`bausteine/frisch.ts`) holt neu, sobald eine Änderungsmeldung trifft, wovon die
Seite abhängt; niemand reicht dafür einen Rückruf durch. Nach einer Änderung bleibt das Alte
stehen, bis das Neue da ist; bei einer anderen Frage (`schluessel`, z. B. ein anderes Konto)
steht es nie da. Eine Liste, die mit dem Bestand wächst, nimmt `useSeitenweise` mit `inSeiten`.

`Marke` am Bereich zeichnet, was neben seinem Namen steht (wie viel zu erledigen ist).

Gebaut sind alle Bereiche. Was man ihnen nicht ansieht:

- **Keine Seite schickt eine ganze Buchung zurück**, sie kann seit Minuten offen sein. Die Kategorie
  allein setzt `kategorieSetzen` (hakt mit ab), alles andere geht über die Aufrufe aus
  `application/buchung/buchungPflege.ts`: Kennung und Änderung. Nie `buchungBearbeiten` und die
  übrigen Aufrufe der alten Maske.
- **Das Blatt einer Buchung hat drei Tiefen.** Ansehen, Kategorie (Tipp auf ihre Zeile) und Abhaken
  stehen offen da; der Stift ändert, was an der Buchung selbst steht; alles Seltene liegt hinter dem
  EINEN Aufklapper (`BuchungMehr`) und wird erst dort geholt. Neues kommt in den Aufklapper, nicht
  daneben.
- **Was feststeht, steht als Zeile da, nicht als gesperrtes Feld**, mit dem Grund darunter: Tag und
  Betrag von der Bank, der Betrag einer Umbuchung oder einer aufgeteilten Buchung.
- **Beim Aufteilen bekommt der erste Teil den Rest.** So geht die Summe immer auf.
- **Bei einer Buchung von der Bank fehlt das Löschen**, ohne ein Wort dazu, und unter „Vielleicht
  doppelt“ steht „Diese entfernen“ nur an der Seite, die nicht von ihr kam. Die Regel hält der
  Use-Case (`src/application/buchung/CLAUDE.md`).
- **Von Hand eingetragen wird nur auf Konten ohne Bankzugang** (`eintragskonten`). Bares von der Bank
  geht über das Blatt der abgerufenen Zeile: „War nur eine Umbuchung".
- **Als was eine Buchung zählt und warum, steht als EIN Satz oben im Aufklapper.** Er kommt aus der
  Einordnung, mit der auch die Übersicht rechnet (`buchungsbearbeitung`); hier wird nur der Satz
  gewählt.
- **Wer Buchungen sucht, sucht in allen Monaten** (`kontosuche`), wer nur filtert, bleibt im Monat.
  Beim Suchen steht kein Anfang und kein Ende da: über Treffern aus vielen Monaten wäre es kein
  Kontostand. Die Monatszeile bleibt stehen, mit gesperrten Pfeilen, damit das Feld nicht springt.
- **„Woher die Buchungen kamen"** (`kontoauszug/HerkunftBlatt.tsx`) klärt, ob eine fehlt. Deshalb steht
  auch ein Abruf ohne Neues da, und eine Zeile sagt nur dann etwas, wenn sie NICHT auf dem Konto ist.
- **Rückt eine Liste nach, gilt einen Augenblick lang kein Tipp** (`useNachruecken`, `bausteine/Abhakliste.tsx`): der
  zweite eines Doppeltipps hakte sonst eine Buchung ab, die niemand gesehen hat.
- **Das Blatt eines Budgets reicht der Rahmen herein** (`useRahmen().BudgetBlatt`): das Blatt
  einer Buchung öffnet es, ist aber ein Baustein, den auch die Rücklagen zeigen, und die kennen
  keine Budgets. Ein Bereich über den Budgets (die Übersicht) importiert es direkt. Dasselbe
  gilt für das Blatt eines Vertrags (`useRahmen().VertragBlatt`).
- **Verträge, Stand:** nur Ausgaben, damit die beiden Karten die Summen der Listen darunter
  sind. Einnahmen und Umbuchungen stehen in den Details unter „Alle Verträge".
- **Verträge: nach „Kündigen oder behalten" fragt niemand.** Der Termin ist eine Angabe im Blatt;
  „Vertrag beenden" steht dort darunter und noch einmal hinter dem Stift.
- **Verträge: wem einer gehört, zeigt und fragt die App erst ab zwei Personen**, hinter dem Stift.
- **Verträge, Details:** vergangene Monate zeigen das Gebuchte, kommende den Plan. Der laufende
  ist die Summe der beiden Karten im Stand.
- **Eine Antwort, nach der die Frage verschwindet, gilt einmal** (`useAntwort`,
  `vertraege/teile.tsx`): geschrieben steht sie noch da, bis die Liste neu geholt ist.
- **Ein Eintrag in einem `Wahlfeld` darf mit der Wahl nicht verschwinden.** Fällt „Konto wählen“
  weg, sobald eines gewählt ist, setzt die Auswahl (Base UI) sich auf den alten Wert zurück.
- **Rücklagen: was fehlt, misst sich am Zurückgelegten, nicht am Stand.** Ist schon etwas
  ausgegeben, liegt der Stand darunter, die Raten enden trotzdem am Ziel. Deshalb steht das
  Ausgegebene dabei. Der Stand ist EINE Liste, nach Arten getrennt stehen sie in den Details.
- **Rücklagen: ein fester Betrag und ein geändertes Ziel gelten beide ab einem Monat.** Was bis
  dahin zurückgelegt ist, bleibt; das und den Betrag ab dann sagt das Formular vor dem Speichern
  (`zielaenderungsplan`, dieselbe Rechnung wie danach), auch, was es für heute heisst, wenn ein
  vergangener Monat gewählt ist, und welche spätere Änderung wegfällt. Vorbelegt ist das Ziel, das
  heute gilt. Nur bei einer, die noch ausgebucht wird (`ziele` ist leer), gilt es seit dem Beginn.
- **Rücklagen: der Ersatz einer Sache hat sein eigenes Formular** (`ruecklagen/Ersatz.tsx`). Gefragt
  sind Wert, Tag und Haltbarkeit, die Buchung des Kaufs füllt die ersten beiden. Ohne neue Angaben
  zur Sache wird beim Speichern nichts neu gerechnet.
- **Rücklagen: was seltener wechselt, hat je ein kleines Blatt** (`ruecklagen/Umstellen.tsx`):
  Kategorie, Ziel oder fester Betrag, das Ausbuchen einer von früher. Ziel und fester Betrag
  wechseln seit dem Beginn; angeboten wird es nur, solange sich das Ziel nicht ab einem Monat
  geändert hat (`umstellbar`).
- **Rücklagen: zugeordnet wird auch von der Rücklage aus** (`ruecklagen/Zuordnen.tsx`), aber nur, was
  noch niemand zugeordnet hat; eine Entscheidung ändert man an der Buchung.
- **Verträge: die Erkennung zeigt ihre Treffer vor dem Speichern** (`vertraege/Erkennungsregel.tsx`).
  Gespeichert ordnet sie den ganzen Bestand neu zu, ausser dem von Hand Zugeordneten. Eine Umbuchung
  hat keine: die App erkennt sie an Konten, Betrag und Tag.
- **Der Weg zum ersten Konto führt in den Bereich Konten**, von überall gleich.
- **Budgets, Details:** die sechs Säulen enden mit dem gezeigten Monat, nicht mit dem laufenden.
  Die letzte ist so immer die Summe der Liste darüber.
- **Vorsorge: was je Monat dazukommt, fragt niemand ab**, es steht in den Verträgen; was
  mitzählt, ändert das Blatt `VorsorgeWahl` aus dem Vermögen (Knopf in den Details). Eine Schätzung ist
  als solche zu erkennen: „voraussichtlich" über der grossen Zahl, `Liste` mit `geplant` in „So
  ist das gerechnet". Die Rendite ist nie vorbelegt (`src/core/vermoegen/CLAUDE.md`).
- **„Es gibt keins" ist eine Antwort.** `Geladenes` hält `null` für „hat nicht geklappt"; ein
  Aufruf, der `null` liefern darf, wird deshalb eingepackt (`alsAntwort`, `vermoegen/teile.tsx`).
- **Vermögen, Stand:** jede Liste geht auf ihre Summe auf. Deshalb stehen dort auch ein
  stillgelegtes Konto mit Rest und Verkauftes am Tag seines letzten Werts; danach steht es unter
  den Einträgen, die nicht mehr mitzählen.
- **Vermögen: ein Eintrag entsteht mit seinem ersten Betrag, in einem Zug.** Die Art schlägt der
  Name vor (`vermoegensartVorschlag`), sie steht im Satz. „Zählt zur Vorsorge" ist nie
  vorbelegt, auch nicht bei einer Versicherung.
- **`VorsorgeWahl` ist die eine Stelle für alles, was zur Vorsorge zählt.** Ein Konto fragt vorher
  und sagt, was sich sonst ändert: es hat EINE Klasse, und die sagt auch, ob sein Geld zum Alltag
  gehört. Wieder dazugenommen bekommt es `vorsorge`, auch wenn es vorher `investment` war.
- **Die Säulen eines Eintrags sind seine letzten sechs Beträge, nicht sechs Monate**: dazwischen
  hat niemand etwas gesagt. Deshalb steht das Jahr dabei.
- **Der Verlauf des Vermögens und der eines Depots sind ein Baustein** (`Spannenverlauf`,
  `vermoegen/teile.tsx`): 6 Monate, 12 Monate, Jahre, und unter den Säulen steht die gewählte.
- **Vermögen, Details:** der Verlauf beginnt mit dem ersten Tag, zu dem es irgendetwas gibt. Ein Haus,
  das erst später eingetragen ist, fehlt davor; deshalb steht unter den Säulen, woraus jede besteht.
- **Die Übersicht zeigt zuerst, was passiert ist und was noch kommt**, dann Konten und Budgets:
  das ist der erste Blick des Eigentümers. Was noch kommt, steht in `Liste` mit `geplant`
  (gestrichelt, ohne Fläche); eine Umbuchung zwischen eigenen Konten ist EINE Zeile ohne
  Vorzeichen und zählt in keine Summe. Die Summen „offen" stehen nicht mehr als Karten da: die
  Verträge stecken in den Abgängen, die Budgets stehen Zeile für Zeile darunter.
- **Was der App noch fehlt, ist EINE Zeile**, der nächste Schritt der Einrichtung (`fehlt`), und sie
  steht nur da, solange etwas fehlt.
- **In den Details stehen zwei Rechnungen untereinander.** „Bis heute" und „Voraussichtlich
  am …" kommen aus einer Antwort (`monatsplan`): Verträge mit dem Betrag, der wirklich abging,
  und eine Buchung mit einem Tag nach heute erst unter „noch". Die Säulen der Monate davor
  (`analysekosten`) verteilen Verträge weiter auf Monate, wie die Analyse.
- **Einstellungen: vier Betriebsarten** (`betriebsart()`, `einstellungen/teile.tsx`): die
  Desktop-App allein, die Desktop-App am Server, das Fenster, die Vorschau. Was in einer nicht
  geht, steht dort nicht, auch nicht gesperrt. Ob ein Gerät den Server verwalten darf, sagt der
  Server (`darfVerwalten`); gefragt wird nur, wenn mit ihm gearbeitet wird.
- **Einstellungen: ein Geheimnis lebt nur mit seinem Blatt.** Passphrase, Wiederherstellungscode
  und das Token eines Agenten stehen im Zustand des Blatts, das sie zeigt oder fragt, nie auf der
  Seite: die bleibt stehen, wenn jemand weitergeht. Das Server-Passwort, die PIN und die
  Produktnummer fragt nur der gemeinsame `ui/bausteine/Passwortdialog`, je Aktion neu; PIN und
  Produktnummer leeren dabei beide Felder mit dem Senden. Das Token eines Agenten wird ausserhalb
  von `Geladenes` gezeichnet, sonst nähme ein gescheitertes Neuladen der Liste es mit. Von einer
  Störung in Rust zeigt die Verschlüsselung nie den Text.
- **Einstellungen: das Blatt bleibt offen, solange der Bestand neu verschlüsselt wird**; der neue
  Code kommt erst mit der Antwort.
- **Einstellungen: ein Gerät sperren fragt nach, ein Verwalter verlangt das Passwort.** Ein
  wartendes Gerät steht ohne Code in der Liste, den liest man am neuen Gerät ab.
- **Eine geänderte Sperrfrist gilt sofort** (`ui/bausteine/sperrfrist.ts`): sie wird nur dort
  gesetzt, weil die Sperre in `App.tsx` läuft und die Frist sonst erst beim Entsperren läse.
- **Das Training öffnet sich aus „Unfertiges ausprobieren“** (`TrainingBesuch.tsx`, `training` am
  `Ort`), ohne die alte Oberfläche. Seinen Inhalt reicht `App.tsx` herein.
- **PIN und TAN leben nur in `fints/Bankfrage.tsx`**, solange die Sitzung läuft, und jede Sitzung
  läuft über `useBankfrage().fuehren`: sie schwärzt PIN und TAN in dem, was die Bank antwortet,
  und wer das Blatt schliesst, beantwortet keine Frage mehr. Eine Maske, die `bankAbrufen` oder
  `bankzugangPruefen` daran vorbei ruft, zeigte beides womöglich an.
- **Der Bankzugang wird unmittelbar vor der Sitzung frisch geholt**, nicht aus der Seite genommen:
  Abruf und Prüfung schreiben ihn mit neuen Bankparametern zurück.
- **Wofür ein Konto da ist, wird gefragt und nie vorbelegt** (`konten/Wofuerfeld.tsx`), beim Anlegen,
  beim Übernehmen von der Bank und aus einer Datei. Geraten zählte jedes neue Konto still zum
  Alltagsgeld. Die Art dagegen ist ein Etikett und folgt dem Namen.
- **Der Stand der Bank wird nie zum Anfangsbestand**, er zählte die abgerufenen Buchungen doppelt.
  Nach dem ersten Abruf zeigt die Kontoseite den Unterschied und führt zum Angleichen.
- **Das Blatt zum leeren Anfang steht neben der Abfrage der Seite** (`useKontoDazu`), nicht in
  ihrem leeren Zustand: mit dem ersten Konto ist der weg, und das Blatt verschwände mitten im Abruf.
- **Eine Zeile aus einer Datei zählt erst, wenn sie verbucht ist**, eine von der Bank sofort. Beide
  stehen in „Zu erledigen", in getrennten Blöcken, und beide zählen in der Zahl daneben. Viele
  Zeilen auf einmal fasst die Suche zusammen statt Kästchen; das setzt nur die Kategorie.
- **Hell oder dunkel hat keinen Schalter**, die Zeile sagt nur, dass die App dem Gerät folgt
  (`../CLAUDE.md`, „Farben nur über Tokens").
- **Analyse: zwei Rechnungen, zwei Wörter.** „Ausgegeben" (Seite Ausgaben) ist, was gebucht ist,
  jede Zahlung in ihrem Monat. „Gekostet" (Verlauf) verteilt Verträge auf ihre Monate und zählt
  Zurückgelegtes mit; daraus folgt „Übrig geblieben", dieselbe Zahl wie in der Übersicht. Der
  laufende Monat steht nicht im Verlauf, weil die Übersicht ihn anders rechnet; sein
  voraussichtliches Ende steht im Ausblick mit der Zahl und den Worten der Übersicht.
- **„Davon ohne Budget" steht bei den Ausgaben**, nicht bei den Budgets: es ist ein Teil derselben
  Ausgaben desselben Monats, und für einen abgeschlossenen dieselbe Zahl wie „Ungeplant" im Verlauf.
  „Neues Budget" steht dort nur, wo an der Kategorie eines hängen kann (`budgethindernis`).
- **Analyse: mehr als sonst ist keine Warnung.** Der Strich im Balken (`marke`) zeigt den Schnitt,
  gefärbt wird nichts. Im laufenden Monat steht kein „weniger": er ist noch nicht zu Ende.

## Die vier Formen

| Form (`data-neu`) | ab | Navigation | Seiten | Blatt |
|---|---|---|---|---|
| `handy` | – | unten, der Rest hinter „Mehr" | eine | von unten, sperrt den Rest |
| `hoch`, Tablet hochkant | 700 px breit und 500 px hoch | schmale Leiste links, alle Bereiche | eine, 640 px | von unten, so breit wie die Spalte |
| `quer`, Tablet quer | 1000 px | schmale Leiste | zwei | rechts, statt der Details |
| `breit`, Rechner | 1200 px, nicht mit dem Finger | links, Namen neben den Zeichen | zwei, zusammen höchstens 1100 px | rechts, statt der Details |

**Hat ein Bereich drei Seiten** (Analyse, Einstellungen), steht in zwei Spalten die erste links,
und die übrigen teilen sich die rechte, mit der Seitenwahl darüber, die nur sie nennt. Das löst
der Rahmen; ein Bereich trägt seine Seiten ein und merkt nichts davon. Geladen wird rechts nur,
was gewählt ist oder war; die nicht gewählte bleibt samt Eingaben und Scrollstelle stehen. Ein
Blatt deckt rechts auch die Seitenwahl zu. Was zusammen zu sehen sein soll, darf deshalb nicht
auf der zweiten und dritten Seite stehen.

Die Höhe zählt, damit ein quer gehaltenes Handy ein Handy bleibt; der Finger, damit ein
grosses Tablet quer nicht als Rechner gilt. **Die Schwellen stehen einmal**, in
`bausteine/form.ts` (`ABFRAGEN`), und die Anordnung einmal, im Abschnitt „Tablet und Rechner"
von `neu.css`. Keine Medienabfrage in CSS dafür: das Ergebnis steht als `data-neu`,
`data-neu-leiste` und `data-neu-spalten` am Wurzelelement.

**Alle Formen sind ein Baum.** Zwei Renderwege verlören jede offene Eingabe, wenn jemand das
Tablet dreht. Auch das Blatt ist in jeder Form derselbe Dialog, nur `modal` oder nicht. Ein
Bereich fragt nach der Form nur, um in zwei Spalten wegzulassen, was daneben schon steht
(`zweispaltig(useForm())`): die Kontowahl steht dann nur links, rechts nennt eine Überschrift
das Konto. Was darunter steht, bleibt dabei an seiner Stelle im Baum.

**Neben der Liste sperrt das Blatt nichts**, und damit gelten vier Regeln
(`bausteine/blattwechsel.ts`):

- **Ein Klick links schliesst erst alles Offene und öffnet dann das Neue.** Nur die Angabe zu
  wechseln reicht nicht: ein Formular darin behielte die Werte der vorigen Sache.
- **Ein geändertes Formular fragt vorher** (`Rueckfrage` aus `Formular`), auch bei der
  Navigation. Geändert ist, was jemand angefasst hat (`angefasst.ts`); ein eigenes Feld in einem
  Formular ruft deshalb `useAngefasst()`, und was in einem Blatt darüber gewählt wird, meldet `Beruehrt`. Escape, „Schließen" und „Zurück" fragen nicht, wie am
  Handy.
- **Ein `Knopf`, der an Ort und Stelle etwas tut, sagt das mit `amOrt`** (abhaken, mehr laden).
  Ohne die Angabe macht das offene Blatt für ihn Platz. So herum, weil eine vergessene Angabe
  dann höchstens einmal zu viel schliesst oder fragt und nie etwas wegwirft.
- **Die Zeile, aus der das Blatt kommt, ist markiert** (`data-offen`, `aria-current`); das
  machen `Zeile`, `BalkenZeile` und `Hinweis` selbst.

Die Details bleiben unter dem Blatt stehen, `inert`, mit ihrer Scrollstelle.

## Was der Rahmen tut (`NeueOberflaeche.tsx`)

- **Geladen wird, was zu sehen ist oder war.** In einer Spalte entsteht eine Seite beim
  ersten Besuch und bleibt dann stehen, samt ihrer Scrollstelle; in zweien entstehen die
  beiden, die zu sehen sind. Beim Wechsel des BEREICHS werden sie abgebaut: ein Bereich, der im
  Hintergrund stehen bliebe, zeigte beim Zurückkommen den Stand von vorhin.
- **Der Zurück-Knopf** führt erst aus dem Blatt, dann zum vorigen Bereich
  (`bausteine/verlauf.ts`, die einzige Stelle, die in die History schreibt). Der Wechsel
  zwischen den Seiten eines Bereichs zählt nicht. In der History stehen nur der Bereich und
  eine Kennung (`angabe`), nie ein Betrag oder ein Name.
- **`angabeSetzen` wechselt die Angabe ohne einen Schritt für „Zurück"**: wer drei Konten
  ansieht, geht mit einem Schritt zurück.
- **Der Pfeil im Kopf** führt zur Übersicht, wie im Entwurf, nicht zum vorigen Bereich.

## Bausteine

Alle in `neu/bausteine/`, einzeln importiert. Beträge kommen als `Betrag` oder über
`useGeld()` hinein, ein Datum über `useDatum()`; keiner formatiert selbst.

| Bedarf | Baustein |
|---|---|
| Betrag in Cent | `Betrag` (`Zahlen`) |
| die eine grosse Zahl oben | `GrosseZahl` (`Zahlen`) |
| kleine Karten | `Karten` mit `Karte` (`Zahlen`) |
| Abschnitt mit Überschrift | `Block` (`Liste`) |
| was noch nicht passiert oder nur geschätzt ist | `Liste` mit `geplant`; mehrere Listen im ersten Blick: mit `dicht` |
| Liste mit Zeilen | `Liste` mit `Zeile` (`Liste`): als Ganzes ein Knopf (`onKlick`) ODER Anzeige mit Knöpfen darunter (`aktionen`), nie beides |
| Zeile mit Balken | `BalkenZeile`, mit einem Strich zum Vergleich: `marke`; ein Balken allein: `Balken` mit `name` (`Liste`) |
| Säulen je Monat | `Saeulen`: bis sechs mit Zahlen; antippbar mit `onWahl`, bei mehr als sechs immer |
| Einzelposten unter einer Summe; eine Zeile unter einer anderen | `Zeile` mit `posten`; mit `tiefe` |
| eine Buchung als Zeile, und ihr Blatt | `Buchungszeile`, `BuchungBlatt` (Kennung und Name genügen) |
| zwei Buchungen vergleichen, die womöglich dieselbe sind | `DoppelteBlatt` |
| eine Kategorie wählen | `Kategorienblatt`, die naheliegenden: `naheliegende`; in einem Formular: `Kategorienfeld` (`Kategorienwahl`) |
| ein Betrag, der ab- oder zufloss | `useBetrag` mit `BetragMitRichtung` (`Buchungsfelder`); im Feld steht nie ein Vorzeichen |
| etwas, das an oder aus ist | `Schalterzeile` (`Liste`): die ganze Zeile schaltet, sofort |
| etwas ansehen oder ändern | `Blatt`; Ändern aus dem Ansehen: ein `Blatt` IM `Blatt`; wechselt der Inhalt, mit `stelle` |
| laden und nach einer Änderung neu laden | `useFrisch` (`frisch`) |
| Buchungen zum Abhaken, einzeln und alle gezeigten | `Abhakliste` |
| ein Knopf, der schreibt | `useSchreiben` mit `Klage` (`Schreiben`): einmal je Tipp, der Fehler steht am Ort |
| unter einer Liste, die seitenweise kommt | `WeitereZeilen` |
| heute, ein Monatsname, der Monat davor | `heute`, `useMonat`, `monatVersetzt` (`zeit`) |
| Knopf | `Knopf`, `Knopfreihe`, `Rundknopf` (`Knopf`) |
| noch kein Konto: der Knopf und das Blatt dahinter | `useKontoDazu` (`neu/fints/KontoDazu`) |
| filtern, einen Zeitraum wählen; ein Konto wählen | `Wahlknoepfe`; `Sachwahl`, die ab fünf zur Liste wird (`Bedienung`) |
| Monat oder Jahr blättern | `Blaettern` (`Bedienung`) |
| farbige Zeile, die auf etwas zeigt | `Hinweis` (`Bedienung`) |
| selten Gebrauchtes | `Aufklapper` (`Bedienung`) |
| vor etwas, das sich nicht zurücknehmen lässt | `Rueckfrage` |
| Formular | `Formular` mit `Textfeld`, `Geheimfeld` (nur Punkte), `Betragsfeld`, `Prozentfeld`, `Wahlfeld`, `Datumfeld` (`Formular`) |
| einen Monat wählen: ab wann, seit wann; bis wann | `Monatsfeld`, `Zielmonatsfeld` (`Monatsfeld`) |
| lädt, nichts da, hat nicht geklappt | `Geladenes` um `useNachladen`; einzeln `Laedt`, `Leer`, `Fehlgeschlagen` (`Zustaende`) |

**Formulare fragen nur, was die App nicht wissen kann.** Alles andere nimmt sie an, sagt es
in EINEM Satz (`satz`) und legt dieselben Annahmen als Felder hinter „Ändern" (`annahmen`).
`useAnnahmen` hält sie: geraten wird mit jeder Eingabe neu, ein angefasstes Feld bleibt.
Ein `Betragsfeld` liest „1.200“ als zwölfhundert, wo der Punkt das Tausenderzeichen ist
(`betragLesen`); `parseBetrag` bleibt, wie der Import ihn braucht.
`onSpeichern` gibt einen Satz zurück, wenn es nicht geht; ein geworfener Fehler steht an
derselben Stelle.

**`neu.css`** trägt alles Aussehen. Klassen beginnen mit `n-`, Farben kommen aus den Tokens.
Die Schriftgrade sind dieselben Tokens, am Handy eine Stufe grösser: so ziehen die geteilten
Bausteine mit. Auch jedes andere Mass, das sich mit der Form ändert (Zeile, Knopf, Balken,
Abstand der Abschnitte), ist ein Token `--n-…`: es steht oben für das Handy und im Abschnitt
„Tablet und Rechner" noch einmal kleiner; keine Regel je Bereich.

Mindestmasse, geprüft in `bausteine/bausteine.test.tsx`:

- Schrift 14 px am Handy, 12 px sonst. Eingaben überall 16 px: darunter vergrössert iOS beim
  Antippen die ganze Seite, auch auf dem iPad.
- Trefferflächen 44 px. Kleiner nur unter `@media (pointer: fine)`, also mit der Maus. Eine
  Ausnahme: die zwölf Säulen eines Jahres sind hoch, aber schmaler; anders passt ein Jahr nicht
  auf ein Handy.
