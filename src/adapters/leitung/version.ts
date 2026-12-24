// Die Version der Schnittstelle zwischen Geräten und Server.
//
// Eine ganze Zahl, nicht die App-Version: die App kann sich oft ändern, ohne dass sich
// ein Aufruf ändert, und umgekehrt. Der Client schickt sie bei jedem Aufruf im Kopf
// (`KOPF_LEITUNG`), der Server nimmt die eigene und die vorige an und weist alles andere
// mit 426 ab — sein Körper nennt beide Seiten, damit der Client sagen kann, wer
// aktualisieren muss.
//
// **Wann sie steigt:** wer die BEDEUTUNG eines Aufrufs ändert (ein Argument, ein Ergebnis,
// eine Regel dahinter) oder die Kodierung, hebt sie um eins. Ein neuer Aufruf braucht
// keine neue Version: ein alter Client kennt ihn nicht und ruft ihn nicht. Weil der Server
// die vorige mitversteht, kann man Server und Geräte nacheinander aktualisieren, nicht
// nur gleichzeitig — auf einem Handy gelingt Gleichzeitigkeit nie.
//
// **Version 2 (2026-12-06): `uebersicht`, `budgetbereich` und `ruecklagen` liefern nur
// noch, was der Bildschirm sofort zeigt.** Bis dahin trugen sie die ganze Sicht über jede
// Buchung des Bestands mit, und die Oberfläche rechnete daraus selbst weiter (Monatswechsel,
// Verlauf, Buchungen eines Budgets oder einer Rücklage, Abschlussvorschau, Auswahlen).
// Dafür gibt es jetzt eigene, kleine Aufrufe. Ein Client der Version 1 fände die Felder
// nicht mehr, auf die er rechnet — die Bedeutung bestehender Aufrufe hat sich geändert.
//
// **Version 3 (2026-12-07): `konten` liefert nur noch die Kontoliste, das Gebuchte kommt
// seitenweise.** Bis dahin trug `konten` jede Buchung, jeden Beleg, jeden Lauf, die
// Einordnungen und die Dublettenurteile des Bestands, und der Kontoauszug rechnete daraus
// selbst Register, Filter und Seiten. Dafür gibt es jetzt `kontoauszug` (eine Seite des
// Gebuchten eines Kontos, gefiltert über das ganze Register, mit laufendem Saldo) und
// `dublettenvergleich`. `herkunft` (die Rohzeilen aller Konten) ist ersetzt durch
// `herkunftszeilen` und `herkunftslaeufe`, je Konto und seitenweise.
//
// **Version 4 (2026-12-07): `buchungsdetail` fragt für EINE Zeile.** Bis dahin trug es jede
// Buchung, jeden Beleg, jeden Lauf, jede Dublettenfreigabe und die Einordnung aller
// Buchungen, und der Buchungsdialog suchte sich daraus Beleg, Gegenbein, Dublette,
// Einordnung und die Kandidaten einer Umbuchung selbst heraus. Jetzt nimmt es die Frage
// (Buchung und/oder Entwurf) als Argument und liefert, was der Dialog über diese Zeile zeigt,
// samt den Auswahlen der Maske. Die Gegenseiten einer Umbuchung kommen aus zwei neuen
// Aufrufen, `gegenbeinkandidaten` (für einen Entwurf) und `paarungskandidaten` (für eine
// gebuchte Zeile).
//
// **Version 5 (2026-12-07): die Analyse fragt je Register nach.** Bis dahin lieferte
// `analyse` die ganze Analysebasis — jede Buchung, jeden Beleg, Verträge, Budgets,
// Rücklagen, den Vermögensbestand —, und die Oberfläche rechnete daraus jedes Register
// selbst. `analyse` ist weg; dafür gibt es je Register einen Aufruf mit Zeitraum oder
// Auswahl (`analysekopf`, `analyseverlauf`, `analysekosten`, `analyseaufschluesselung`,
// `analysebuchungen`, `analysekategorien`, `analyseausblick`, `analyseplanrechnung`,
// `analysebefunde`, `analyseungeplant`, `analysebericht`, `depotentwicklung`). Und `depots`
// trägt keine Wertreihe mehr, sondern den Stand je Depot mit der Veränderung zum
// vorletzten Stichtag (`seitLetztemStand`) — die Übersicht rechnete sie bis dahin selbst.
//
// **Version 6 (2026-12-07): die Verträge fragen nach.** Bis dahin trug `vertraege` je
// Vertrag alle zugeordneten Zahlungen und alle Zuordnungskandidaten, und der
// Vertragsdialog holte mit `spuren` und `vertragszuordnungen` jede Zahlungsspur und jede
// Zuordnung des Bestands, um Probe und Merkmalsvorschlag selbst zu rechnen. Beide sind weg,
// ebenso `vertragszuordnungenAbgleichen` (jeder Schreibweg pflegt seitdem selbst). Dafür
// fragt der Bildschirm nach: `vertragszahlungen` und `zuordnungsvorschlaege` (ein Vertrag,
// eine Seite), `erkennungsprobe` (eine Regel, die jüngsten Treffer mit der Zahl aller) und
// `merkmalsvorschlag` (ein Vertrag). Eine Vertragszeile trägt die Kandidaten nur noch als
// Zahl.
//
// **Version 7 (2026-12-07): die Review-Inbox fragt nach.** Bis dahin holte sie mit
// `umsaetze` jeden Beleg des Bestands, mit `offeneUmsaetze` und `importLaeufe` den Stapel
// und die Läufe und mit `kategorisierung` die Quellen der Kategorisierungskette samt Modell,
// und rechnete Stapel, Dublettenverdacht und die Begründung eines Vorschlags selbst. Alle
// vier sind weg. Dafür liefert `inbox` eine Seite der Inbox (Filter am Ort der Daten, Verdacht
// und Begründung je Zeile, die Zähler über die ganze Inbox), `weggelegte` den Rückweg
// seitenweise, und `inboxVerbuchen` und `inboxRestVerwerfen` schreiben über die ganze Inbox
// statt über eine mitgeschickte Liste. Das Anlegen eines Online-Kontos fragt mit
// `letzterBelegtag` je Konto nach dem jüngsten Belegtag statt nach jedem Beleg.
//
// **Version 8 (2026-12-07): das Training fragt nach.** Bis dahin lieferte `trainingsdaten`
// das ganze Trainingsmaterial — jedes Lernbeispiel, das Vokabular mit der Verteilung jedes
// Wortes —, `modellStand` das Modell samt Gewichten, `modellTrainieren` Material und
// Bewertung mit jeder Vorhersage, `laufhistorie` jeden Lauf mit seinen Vorhersagen, und
// `kategorieAbgleichVorschau` den ganzen Plan, den `kategorieAbgleichAnwenden` wieder
// zurücknahm. Gleich heissen sie weiter, aber jeder liefert, was seine Karte zeigt:
// `trainingsdaten` die Zahlen über das Material, `modellStand` den Stand ohne Gewichte,
// `modellTrainieren` Matrix und Verwechslungspaare fertig (ohne die Zeilen dahinter),
// `laufhistorie` die Kennzahlen je Lauf, die Vorschau die Übergänge samt einer Kennung, und
// `kategorieAbgleichAnwenden` nimmt nur noch die Kennung. Neu sind `wortbestand` (Filter,
// Sortierung, Seite) für die Liste der Wörter und `verwechslungszeilen` (Lauf, Paar, Seite)
// für die Zeilen hinter einem Verwechslungspaar.
//
// **Version 9 (2026-12-13): der Kontoauszug lädt nach einer Änderung nur, was sie betrifft.**
// Eine Zeile von `kontoauszug` trug bis dahin neben der Buchung die ganze Registerzeile des
// Kerns — Datum, Betrag, Kategorie, Quelle, Gegenkonto und Kennung zum zweiten Mal, dazu
// Charakter und Bezeichnung, die die Liste nicht las — und den Verwendungszweck, den nur die
// Suche am Ort der Daten braucht. Jetzt trägt sie die Buchung, den laufenden Saldo
// (`saldo`) und `zukuenftig`, die Buchung ist Pflicht, und ein leerer Dublettenverdacht oder
// Vertragsname fehlt, statt als `undefined` mitzugehen. Neu ist `kontoauszugzeilen` (Konto,
// Kennungen, Tag): einzelne Zeilen, gerechnet wie eine Seite — nach dem Prüf-Marker ersetzt
// der Bildschirm damit eine Zeile, statt Kontoliste und Seiten neu zu holen.
//
// **Version 10 (2026-12-13): `konten` trägt nur noch die Kontoliste.** Bis dahin lieferte es
// neben den Zeilen den ganzen Kategorienbaum, die Kontonamen und die Vormerkungen aller
// Konten, und jede Zeile trug den jüngsten Anker, die Lücken zwischen allen Ankern, den
// Vorschlag für den Anfangsbestand und die Positionen ihres Depots — nach jeder Änderung neu,
// obwohl der Kontoauszug davon nur den Baum (einmal) und Vormerkungen und Depot des
// gewählten Kontos zeigte, und Lücken und Vorschlag gar nicht (die zeigt der Abgleich). Jetzt
// trägt eine Zeile Konto, Bewegungen, Stand, `online`, die Abweichung am jüngsten Anker und
// am Depot-Konto den zuletzt gemeldeten Wert. Neu sind `kontodetail` (ein Konto:
// Vormerkungen, Depot mit Positionen) und `kategorienliste` (der Baum allein).
//
// **Version 11 (2026-12-13): jede Antwort ist ein Umschlag mit der Änderungsmeldung.** Der
// Körper einer 200 auf `/api/aufruf` ist `{ ergebnis, aenderung }`: das Ergebnis wie bisher
// und, bei einem Schreibaufruf, was er geändert hat (`application/aenderungsmeldung.ts`),
// sonst `null`. So bekommt das Fenster die Meldung auf demselben Weg wie die App lokal, ohne
// dass sich der Rückgabewert eines Schreibaufrufs ändert. Dazu fragt `kontoauszugzeilen`
// mit dem Filter des Bildschirms (Konto, Kennungen, Filter, Tag) und liefert die passenden
// Zeilen mit ihrer Stelle unter den Treffern samt dem Kopf der Liste, statt einer blossen
// Liste von Zeilen.
//
// **Version 12 (2026-12-23): `vertragAktualisieren` lässt stehen, was die Eingabe nicht
// nennt.** Bis dahin leerte ein fehlendes Feld den Bestand, also bei jedem Speichern
// Vertragsnummer und Notizen, die keine Maske kennt; ein unbekannter Vertrag wurde neu
// angelegt und ist jetzt ein Fehler. Ein Gerät der Version 11 wird weiter verstanden: es
// schickt ein geleertes Feld als `undefined` mit Schlüssel, und das leert wie bisher.
//
// Ebenfalls in Version 12, ohne sie zu heben: `budgetErstellen` nimmt `angespart` an und
// `budgetAendern` `art`, `budgetblatt` nennt dazu `arten` und `nichtVor`. Alles kommt nur
// dazu; wer es nicht schickt, bekommt dasselbe wie vorher. Eine 13 sperrte Geräte der Version
// 11 aus, ohne dass sich für sie etwas geändert hat. Ein Server, der die Angaben noch nicht
// kennt, überginge sie still — den gibt es nur auf Entwicklungsständen, denn Version 12 stand
// bis hierher in keiner ausgelieferten Fassung.
//
// Und ebenso: `vertragAktualisieren` und `vertragAendern` nehmen als letztes Argument den
// heutigen Tag. Fehlt er, merkt sich der Vertrag einen Wechsel des Turnus nicht, wie vorher.
//
// **Version 13 (2026-12-23): ein geändertes Ziel einer Rücklage gilt ab einem Monat.**
// `ruecklageAendern` nimmt an `ziel` ein `abMonat`, `ruecklageAktualisieren` ein `zielAb`;
// `ruecklageblatt` nennt die `ziele`, und eine Rücklage trägt `zielaenderungen`. Alles kommt nur
// dazu, und trotzdem eine neue Version: ein Server der Version 12 überginge `abMonat` still und
// rechnete die Monate davor um, das Gegenteil dessen, was das Formular gerade zugesagt hat. So
// sagt das Gerät stattdessen, dass der Server zu alt ist.
//
// Ein Gerät der Version 12 wird weiter verstanden: ohne den Monat gilt sein Ziel seit dem Beginn,
// wie sein Formular es sagt. Hat sich das Ziel schon ab einem Monat geändert, wird das abgewiesen.
// Eines der Version 11 wird damit nicht mehr verstanden und meldet „App zu alt". Ein neuer
// Aufrufname hätte das vermieden, aber nur fürs Schreiben: das Blatt eines Servers der Version 12
// nennt keine `ziele`, und das neue Formular rechnet mit ihnen.

//
// **Version 14 (2026-12-24): die Aufrufe der alten Oberfläche sind weg.** Sie ist gelöscht, und mit
// ihr, was nur sie rief: die Kontoliste und der Kontoauszug, der Buchungsdialog, die Register der
// Analyse, die Bereichssichten von Budgets, Rücklagen, Verträgen und Vermögen und ihre
// Schreibwege mit ganzen Datensätzen. Die übrigen Aufrufe meinen dasselbe wie vorher.

export const LEITUNG_VERSION = 14;

/** Der Kopf, in dem der Client seine Version schickt. */
export const KOPF_LEITUNG = "x-mm-leitung";

/**
 * Der Kopf, in dem das Fenster seine Sitzung mitschickt (`sitzungsspeicher.ts`, `server/sitzung.ts`).
 * Einen Namen für beide Seiten, damit sie nicht auseinanderlaufen.
 */
export const KOPF_SITZUNG = "x-mm-sitzung";

/**
 * Versionen, deren Server die VORIGE nicht mitversteht — die Ausnahme von der Regel oben,
 * je mit Grund. Wer hier einträgt, sperrt alle Geräte des alten Standes aus, bis sie
 * aktualisiert sind; sie melden dann „App zu alt" (426) über den gewohnten Weg.
 *
 * - **2** (2026-12-06, Entscheidung des Eigentümers): die vorige Form zu bedienen hiesse,
 *   die Sichten über den ganzen Kontoauszug als zweiten Weg zu behalten, und genau sie
 *   sollten aus der Leitung verschwinden. Eine Version 1 war nur auf Vorabständen
 *   unterwegs.
 * - **3** (2026-12-07, Entscheidung des Eigentümers, aus demselben Grund): die vorige Form
 *   zu bedienen hiesse, `konten` mit allen Buchungen, Belegen und Läufen und `herkunft` mit
 *   allen Rohzeilen als zweiten Weg zu behalten. Ein Gerät der Version 2 rechnete auf Felder,
 *   die es nicht mehr gibt; es meldet „App zu alt". Version 2 stand bis dahin in keiner
 *   ausgelieferten Fassung, auch in keiner Vorabversion.
 * - **4** (2026-12-07, aus demselben Grund wie 3): die vorige Form zu bedienen hiesse,
 *   `buchungsdetail` ohne Argument mit dem ganzen Bestand als zweiten Weg zu behalten. Ein
 *   Gerät der Version 3 riefe es ohne Frage auf und rechnete auf Listen, die es nicht mehr
 *   gibt; es meldet „App zu alt". Version 3 entstand am selben Tag und stand in keiner
 *   ausgelieferten Fassung.
 * - **5** (2026-12-07, aus demselben Grund wie 3): die vorige Form zu bedienen hiesse,
 *   `analyse` mit der ganzen Analysebasis als zweiten Weg zu behalten. Ein Gerät der
 *   Version 4 riefe es beim Öffnen der Analyse auf und läse in der Übersicht die Wertreihe
 *   aus `depots`, die es nicht mehr gibt; es meldet „App zu alt". Version 4 entstand am
 *   selben Tag und stand in keiner ausgelieferten Fassung.
 * - **6** (2026-12-07, aus demselben Grund wie 3): die vorige Form zu bedienen hiesse,
 *   `spuren` und `vertragszuordnungen` mit dem ganzen Bestand als zweiten Weg zu behalten
 *   und die Listen in `vertraege` mitzuschicken. Ein Gerät der Version 5 riefe beim Öffnen
 *   eines Vertrags `spuren` auf und läse an der Zeile Listen, die es nicht mehr gibt; es
 *   meldet „App zu alt". Version 5 entstand am selben Tag und stand in keiner
 *   ausgelieferten Fassung.
 * - **7** (2026-12-07, aus demselben Grund wie 3): die vorige Form zu bedienen hiesse,
 *   `umsaetze` mit jedem Beleg des Bestands und `kategorisierung` mit dem ganzen Modell als
 *   zweiten Weg zu behalten. Ein Gerät der Version 6 riefe beim Öffnen der Inbox
 *   `offeneUmsaetze` und `umsaetze` auf; es meldet „App zu alt". Version 6 entstand am
 *   selben Tag und stand in keiner ausgelieferten Fassung.
 * - **8** (2026-12-07, aus demselben Grund wie 3): die vorige Form zu bedienen hiesse,
 *   `trainingsdaten` mit dem ganzen Material und `kategorieAbgleichVorschau` mit dem ganzen
 *   Plan als zweiten Weg zu behalten. Ein Gerät der Version 7 läse in der Werkbank Listen,
 *   die es nicht mehr gibt, und schickte zum Übernehmen einen Plan statt einer Kennung; es
 *   meldet „App zu alt". Version 7 entstand am selben Tag und stand in keiner
 *   ausgelieferten Fassung.
 * - **9** (2026-12-13, aus demselben Grund wie 3): die vorige Form zu bedienen hiesse, jede
 *   Zeile des Kontoauszugs in zwei Formen zu bauen — mit der Registerzeile des Kerns für
 *   Geräte der Version 8, ohne für die neuen. Ein Gerät der Version 8 läse an jeder Zeile
 *   `zeile`, das es nicht mehr gibt, und der Kontoauszug bliebe leer stehen; es meldet „App
 *   zu alt". Version 8 stand in keiner ausgelieferten Fassung.
 * - **10** (2026-12-13, aus demselben Grund wie 3): die vorige Form zu bedienen hiesse,
 *   `konten` mit Kategorienbaum, Vormerkungen aller Konten, Lücken und Depotpositionen als
 *   zweiten Weg zu behalten. Ein Gerät der Version 9 läse Kategorien und Vormerkungen aus
 *   `konten`, die es nicht mehr gibt, und der Kontoauszug bräche ab; es meldet „App zu alt".
 *   Version 9 stand in keiner ausgelieferten Fassung.
 * - **11** (2026-12-13, aus demselben Grund wie 3): die vorige Form zu bedienen hiesse, jede
 *   Antwort in zwei Formen zu senden, mit Umschlag und ohne, und `kontoauszugzeilen` mit und
 *   ohne Filter. Ein Gerät der Version 10 läse den Umschlag als Ergebnis und jede Ansicht
 *   bräche ab; es meldet „App zu alt". Version 10 stand in keiner ausgelieferten Fassung.
 * - **14** (2026-12-24): die vorige Form zu bedienen hiesse, die Aufrufe der gelöschten
 *   Oberfläche als zweiten Weg zu behalten. Ein Gerät der Version 13 zeigt ab Werk noch sie und
 *   riefe Namen, die der Server nicht mehr kennt; es meldet stattdessen „App zu alt". Version 13
 *   stand in keiner ausgelieferten Fassung.
 */
const OHNE_VORGAENGER: ReadonlySet<number> = new Set([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 14]);

/** Die Versionen, die ein Server dieses Standes versteht: seine eigene und — ausser oben — die vorige. */
export function angenommeneVersionen(eigene: number = LEITUNG_VERSION): number[] {
  if (OHNE_VORGAENGER.has(eigene)) return [eigene];
  return [eigene, eigene - 1].filter((v) => v >= 1);
}
