// Schema-Migrationen — reine Daten, ohne Abhängigkeit zu Tauri/IO, damit die Kette
// isoliert (gegen ein In-Memory-SQLite) getestet werden kann. db.ts wendet sie an;
// die Reihenfolge ist die Wahrheit, Versionen sind streng aufsteigend und vorwärts.

export interface Migration {
  version: number;
  sql: string[];
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1, // P0 — Walking Skeleton
    sql: [
      `CREATE TABLE IF NOT EXISTS zahlungsregel (
        id          TEXT PRIMARY KEY,
        bezeichnung TEXT    NOT NULL,
        betrag      INTEGER NOT NULL,
        rhythmus    TEXT    NOT NULL,
        startdatum  TEXT    NOT NULL,
        charakter   TEXT    NOT NULL
      )`,
    ],
  },
  {
    version: 2, // P1 — Stammdaten
    sql: [
      `CREATE TABLE IF NOT EXISTS person (
        id           TEXT PRIMARY KEY,
        name         TEXT NOT NULL,
        geburtsdatum TEXT,
        rolle        TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS zahlungskonto (
        id          TEXT PRIMARY KEY,
        bezeichnung TEXT NOT NULL,
        typ         TEXT NOT NULL,
        iban        TEXT,
        inhaber_ids TEXT NOT NULL DEFAULT '[]'
      )`,
      `CREATE TABLE IF NOT EXISTS kategorie (
        id                TEXT PRIMARY KEY,
        name              TEXT NOT NULL,
        eltern_id         TEXT,
        default_charakter TEXT NOT NULL
      )`,
      `ALTER TABLE zahlungsregel ADD COLUMN konto_id TEXT`,
      `ALTER TABLE zahlungsregel ADD COLUMN kategorie_id TEXT`,
    ],
  },
  {
    version: 3, // P2.1 — Verträge
    sql: [
      `CREATE TABLE IF NOT EXISTS vertrag (
        id                     TEXT PRIMARY KEY,
        anbieter               TEXT NOT NULL,
        vertragsnummer         TEXT,
        inhaber_id             TEXT,
        beginn                 TEXT NOT NULL,
        mindestlaufzeit_monate INTEGER,
        verlaengerung          TEXT NOT NULL,
        verlaengerung_monate   INTEGER,
        kuendigungsfrist_monate INTEGER,
        status                 TEXT NOT NULL,
        notizen                TEXT
      )`,
      `ALTER TABLE zahlungsregel ADD COLUMN vertrag_id TEXT`,
    ],
  },
  {
    version: 4, // P2.2 — Budgets
    sql: [
      `CREATE TABLE IF NOT EXISTS budget (
        id           TEXT PRIMARY KEY,
        kategorie_id TEXT    NOT NULL,
        rahmen       INTEGER NOT NULL,
        periode      TEXT    NOT NULL
      )`,
    ],
  },
  {
    version: 5, // P2.3 — Töpfe
    sql: [
      `CREATE TABLE IF NOT EXISTS topf (
        id                   TEXT PRIMARY KEY,
        typ                  TEXT NOT NULL,
        bezeichnung          TEXT NOT NULL,
        start                TEXT NOT NULL,
        kategorie_id         TEXT,
        wiederbeschaffung    INTEGER,
        nutzungsdauer_monate INTEGER,
        schaetzbetrag        INTEGER,
        frist_monate         INTEGER,
        zufuehrung_pro_monat INTEGER,
        sparziel             INTEGER
      )`,
    ],
  },
  {
    version: 6, // P2.5 — Inventar
    sql: [
      `CREATE TABLE IF NOT EXISTS inventargegenstand (
        id                   TEXT PRIMARY KEY,
        bezeichnung          TEXT    NOT NULL,
        wiederbeschaffung    INTEGER NOT NULL,
        nutzungsdauer_monate INTEGER NOT NULL,
        anschaffung          TEXT    NOT NULL,
        kategorie_id         TEXT
      )`,
      `ALTER TABLE topf ADD COLUMN inventar_id TEXT`,
    ],
  },
  {
    version: 7, // P2.6 — Szenario (What-if), getrennt vom Plan
    sql: [
      `CREATE TABLE IF NOT EXISTS szenario (
        id   TEXT PRIMARY KEY,
        name TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS szenario_posten (
        id          TEXT PRIMARY KEY,
        szenario_id TEXT    NOT NULL,
        bezeichnung TEXT    NOT NULL,
        betrag      INTEGER NOT NULL,
        rhythmus    TEXT    NOT NULL,
        startdatum  TEXT    NOT NULL,
        charakter   TEXT    NOT NULL
      )`,
    ],
  },
  {
    version: 8, // Konten: manueller Kontostand
    sql: [`ALTER TABLE zahlungskonto ADD COLUMN kontostand INTEGER NOT NULL DEFAULT 0`],
  },
  {
    version: 9, // P3 — Ist light (ADR-0002): app-seitiges Ist-Journal hinter dem Ledger-Port
    sql: [
      `CREATE TABLE IF NOT EXISTS ist_buchung (
        id               TEXT PRIMARY KEY,
        datum            TEXT    NOT NULL,
        betrag           INTEGER NOT NULL,
        konto_id         TEXT    NOT NULL,
        kategorie_id     TEXT,
        charakter        TEXT    NOT NULL,
        quelle           TEXT    NOT NULL,
        plan_quelle_id   TEXT,
        plan_faelligkeit TEXT,
        roh_hash         TEXT
      )`,
      // 1:1-Matching/Dedup: pro (Plan-Quelle, Fälligkeit) höchstens eine Ist-Buchung.
      `CREATE UNIQUE INDEX IF NOT EXISTS ux_ist_planref
        ON ist_buchung (plan_quelle_id, plan_faelligkeit)
        WHERE plan_quelle_id IS NOT NULL`,
    ],
  },
  {
    version: 10, // Konto-Register: Freitext-Notiz für manuelle Buchungen
    sql: [`ALTER TABLE ist_buchung ADD COLUMN notiz TEXT`],
  },
  {
    version: 11, // Umbuchen: zwei verknüpfte Beine (transferId) + Gegenkonto
    sql: [
      `ALTER TABLE ist_buchung ADD COLUMN transfer_id TEXT`,
      `ALTER TABLE ist_buchung ADD COLUMN gegenkonto_id TEXT`,
    ],
  },
  {
    version: 12, // ADR-0004 — Haushalts-Einstellungen (Währung, Locale, Sprache) als Key/Value
    sql: [
      `CREATE TABLE IF NOT EXISTS einstellung (
        schluessel TEXT PRIMARY KEY,
        wert       TEXT NOT NULL
      )`,
    ],
  },
  {
    version: 13, // ADR-0003 — Verwendung: explizit benanntes Gegenkonto (Topf) an der Ist-Buchung
    sql: [`ALTER TABLE ist_buchung ADD COLUMN verwendung_topf_id TEXT`],
  },
  {
    version: 14, // Import (TAKTIK-IMPORT): Import-Lauf + Umsatz-Entwurfsstapel mit Dedup
    sql: [
      `CREATE TABLE IF NOT EXISTS import_lauf (
        id         TEXT PRIMARY KEY,
        quelle     TEXT    NOT NULL,
        zeitpunkt  TEXT    NOT NULL,
        dateiname  TEXT,
        eingelesen INTEGER NOT NULL DEFAULT 0,
        neu        INTEGER NOT NULL DEFAULT 0,
        duplikate  INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE TABLE IF NOT EXISTS umsatz (
        id                     TEXT    PRIMARY KEY,
        lauf_id                TEXT    NOT NULL,
        zahlungskonto_id       TEXT    NOT NULL,
        buchungstag            TEXT    NOT NULL,
        valuta                 TEXT,
        betrag                 INTEGER NOT NULL,
        waehrung               TEXT    NOT NULL,
        gegenpartei            TEXT    NOT NULL,
        verwendungszweck       TEXT    NOT NULL,
        roh_hash               TEXT    NOT NULL,
        native_id              TEXT,
        status                 TEXT    NOT NULL,
        vorschlag_kategorie_id TEXT,
        vorschlag_charakter    TEXT,
        vorschlag_quelle       TEXT,
        istbuchung_id          TEXT
      )`,
      // Schnelle Duplikaterkennung über beide gewählten Schlüssel.
      `CREATE INDEX IF NOT EXISTS ix_umsatz_roh_hash ON umsatz (roh_hash)`,
      `CREATE INDEX IF NOT EXISTS ix_umsatz_native_id ON umsatz (native_id) WHERE native_id IS NOT NULL`,
    ],
  },
  {
    version: 15, // S-7 — Buchung splitten: Teilbeträge je Kategorie an der Ist-Buchung
    sql: [
      // Value Objects im Aggregat IstBuchung: keine eigene fachliche Identität, Lebenszeit
      // an die Buchung gekoppelt. Die Zeilen-Id trägt nur die Persistenz.
      //
      // Kein Datenumbau — reines Anlegen. Das ist hier wichtig, weil nicht verifiziert
      // ist, ob BEGIN/COMMIT über tauri-plugin-sql auf derselben Connection landen: bei
      // einem Teilabbruch bleibt höchstens die Tabelle ohne Versionseintrag stehen, und
      // der nächste Lauf legt sie per IF NOT EXISTS folgenlos erneut an.
      `CREATE TABLE IF NOT EXISTS ist_buchung_aufteilung (
        id            TEXT    PRIMARY KEY,
        istbuchung_id TEXT    NOT NULL,
        kategorie_id  TEXT    NOT NULL,
        betrag        INTEGER NOT NULL,
        notiz         TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS ix_aufteilung_buchung ON ist_buchung_aufteilung (istbuchung_id)`,
    ],
  },
  {
    version: 16, // Gläubiger-ID am Umsatz — Schlüssel für Vertragserkennung und Regel-Schicht
    sql: [
      // Finanzguru liefert sie („Glaeubiger-ID"), RohUmsatz trug sie, der Umsatz nicht:
      // beim Übernehmen ging sie verloren. Eine SEPA-Mandatsreferenz identifiziert einen
      // Zahlungsempfänger eindeutig — anders als ein abgeschnittener, normalisierter Name.
      `ALTER TABLE umsatz ADD COLUMN glaeubiger_id TEXT`,
      `CREATE INDEX IF NOT EXISTS ix_umsatz_glaeubiger ON umsatz (glaeubiger_id) WHERE glaeubiger_id IS NOT NULL`,
    ],
  },
  {
    version: 17, // Inventar rein kalkulatorisch: Konto, auf dem die Rücklage tatsächlich liegt
    sql: [
      // Der Ersatz-Topf ist entfallen; was zurückgelegt ist, wird nicht mehr gebucht,
      // sondern gegen den realen Stand DIESES Kontos abgeglichen (siehe core/inventar.ts).
      // Reines Anlegen einer Spalte, kein Datenumbau — wiederholbar (migrate() überspringt
      // vorhandene Spalten per PRAGMA table_info).
      `ALTER TABLE inventargegenstand ADD COLUMN konto_id TEXT`,
    ],
  },
  {
    version: 18, // Alpha-Aufräumen: leere Hüllen von Szenario und Ersatz-Topf abräumen
    sql: [
      // ALPHA (siehe CLAUDE.md): Die App ist nicht veröffentlicht, es gibt keine fremden
      // Datenbestände zu schonen. Deshalb wird hier ausnahmsweise WEGGENOMMEN statt nur
      // angehängt — sonst schleppte das Schema auf Dauer Tabellen mit, die kein Code mehr
      // kennt, und der nächste Blick ins Schema fragte sich, wofür sie stehen.
      //
      // Der Rest der Regel gilt unverändert: append-only (Migration 18 ist neu, 1–17
      // bleiben unberührt), forward-only, und jedes Statement WIEDERHOLBAR — `IF EXISTS`
      // bei den Tabellen, und `DROP COLUMN` überspringt migrate(), wenn die Spalte fehlt.
      //
      // Kein Datenumbau: alle drei Ziele waren beim Umbau am 2026-08-16 nachweislich leer
      // (szenario 0 Zeilen, szenario_posten 0, topf 0). Es geht nichts verloren.

      // Szenarien — der What-if-Layer ist mit dem Bereich Planung entfallen.
      `DROP TABLE IF EXISTS szenario_posten`,
      `DROP TABLE IF EXISTS szenario`,

      // Ersatz-Topf — das Inventar rechnet seine Rücklage selbst (core/inventar.ts).
      // Damit sind diese drei Spalten an `topf` ohne Bedeutung; TopfTyp kennt nur noch
      // puffer und spartopf.
      `ALTER TABLE topf DROP COLUMN wiederbeschaffung`,
      `ALTER TABLE topf DROP COLUMN nutzungsdauer_monate`,
      `ALTER TABLE topf DROP COLUMN inventar_id`,
    ],
  },
  {
    version: 19, // Vertrag ↔ Ist-Buchung: Erkennungsregel je Vertrag, Zuordnung je Buchung
    sql: [
      // Bis hierher zeigte der Vertrag auf KEINE Buchung; die Zugehörigkeit wurde jedes
      // Mal aus dem Empfängernamen abgeleitet (core/vertragErkennung#anbieterSchluessel).
      // Zwei Tabellen statt Spalten am Vertrag, weil es zwei verschiedene Dinge sind:
      // die REGEL (wie erkenne ich die Zahlungen dieses Vertrags — änderbar, einsehbar)
      // und das ERGEBNIS je Buchung (samt Herkunft, damit Handarbeit den Abgleich
      // überlebt). Dasselbe Muster wie Vertrag ↔ Zahlungsregel: getrennte Kontexte,
      // verknüpft über vertragId.
      //
      // Reines Anlegen, kein Datenumbau — wiederholbar.
      `CREATE TABLE IF NOT EXISTS vertrag_erkennung (
        vertrag_id  TEXT    PRIMARY KEY,
        schluessel  TEXT    NOT NULL,
        betrag_von  INTEGER,
        betrag_bis  INTEGER,
        gueltig_ab  TEXT,
        gueltig_bis TEXT,
        konto_id    TEXT
      )`,
      // `vertrag_id` NULL ist hier eine AUSSAGE („gehört ausdrücklich zu keinem Vertrag"),
      // kein fehlender Wert — nur so überlebt eine Korrektur den nächsten Abgleich.
      // Deshalb auch kein NOT NULL. herkunft: 'automatisch' | 'manuell'.
      `CREATE TABLE IF NOT EXISTS vertrag_zuordnung (
        istbuchung_id TEXT PRIMARY KEY,
        vertrag_id    TEXT,
        herkunft      TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS ix_vertrag_zuordnung_vertrag ON vertrag_zuordnung (vertrag_id)`,
    ],
  },
  {
    version: 20, // Herkunft der KATEGORIE an der Ist-Buchung (Fundament der Auto-Kategorisierung)
    sql: [
      // `quelle` sagt, woher die BUCHUNG kommt (import/manuell/bezahlt-markiert) — nicht,
      // woher ihre KATEGORIE kommt. Solange das fehlt, kann ein automatischer Lauf nicht
      // unterscheiden, ob er einen eigenen früheren Treffer korrigiert oder eine
      // Handentscheidung plattmacht. Dasselbe Problem war bei Vertrag ↔ Buchung schon
      // gelöst (vertrag_zuordnung.herkunft, Migration 19); hier fehlte es.
      //
      // DEFAULT 'automatisch' ist für den Bestand fachlich richtig: er stammt aus einem
      // Import und wurde über das Finanzguru-Remapping kategorisiert, nicht von Hand.
      // Damit greift ein späterer Abgleich auf allem, was nie jemand angefasst hat —
      // und lässt genau das in Ruhe, was jemand angefasst hat.
      //
      // Reines Anlegen mit Default, kein Datenumbau — wiederholbar (`migrate()`
      // überspringt einen Zugang, dessen Spalte schon existiert).
      `ALTER TABLE ist_buchung ADD COLUMN kategorie_herkunft TEXT NOT NULL DEFAULT 'automatisch'`,
    ],
  },
  {
    version: 21, // Klassifikator: das trainierte Modell der automatischen Kategorisierung
    sql: [
      // EINE Zeile, feste Id — es gibt genau ein aktuelles Modell, und ein Training
      // ersetzt es vollständig. Keine Historie: ein altes Modell ist nicht „auch eine
      // Meinung", sondern ein überholter Stand, und aus dem Bestand jederzeit in
      // Millisekunden neu herstellbar.
      //
      // Vokabular und Kategorien als Textliste, die Gewichte als base64-kodierte
      // Float32-Matrix. Kein eigenes Zahlenformat, keine Zeile je Gewicht: bei ~2000
      // Merkmalen × ~50 Kategorien wären das 100.000 Zeilen für einen Wert, den ohnehin
      // niemand einzeln liest.
      `CREATE TABLE IF NOT EXISTS klassifikator_modell (
        id             TEXT    PRIMARY KEY,
        kategorien     TEXT    NOT NULL,
        vokabular      TEXT    NOT NULL,
        gewichte       TEXT    NOT NULL,
        bias           TEXT    NOT NULL,
        beispiele      INTEGER NOT NULL,
        trainiert_am   TEXT    NOT NULL,
        genauigkeit    REAL
      )`,
    ],
  },
  {
    version: 22, // Merkmale steuerbar: welche Wörter nicht ins Training gehen
    sql: [
      // Eine Zeile je ausgeschlossenem Wort. `herkuenfte` NULL heißt „überall", sonst
      // kommagetrennte Herkünfte (empGanz, empWort, vwz, gid, vz) — dasselbe Wort kann
      // im Empfängerfeld brauchbar und im Verwendungszweck Rauschen sein.
      //
      // Die aktiven Herkünfte selbst stehen NICHT hier, sondern in `einstellung`: das
      // sind fünf Schalter, genau der Fall, für den die Key/Value-Tabelle da ist. Eine
      // eigene Tabelle für fünf Zeilen mit festen Schlüsseln wäre Schema ohne Gegenwert.
      //
      // `quelle` hält fest, ob ein Eintrag mitgeliefert wurde oder von Hand kam. Ohne das
      // ließe sich die eigene Pflege nicht von der Grundausstattung trennen — und ein
      // späteres Nachliefern neuer Standardwörter könnte eigene Entscheidungen
      // überschreiben, ohne dass es auffiele.
      `CREATE TABLE IF NOT EXISTS merkmal_ausschluss (
        wort       TEXT PRIMARY KEY,
        herkuenfte TEXT,
        quelle     TEXT NOT NULL DEFAULT 'standard'
      )`,
    ],
  },
  {
    version: 23, // Der Vertrag trägt eine Kategorie — Kopf der Kategorisierungs-Kette
    sql: [
      // Bisher hing die Kategorie nur an der abgeleiteten Zahlungsregel. Für die
      // automatische Kategorisierung ist das die falsche Stelle: was eine Buchung trifft,
      // ist die Vertragszuordnung (Migration 19), und die zeigt auf den VERTRAG. Über die
      // Zahlungsregel zu gehen hieße, sich auf eine Ableitung zu verlassen, die es nicht
      // für jeden Vertrag gibt.
      //
      // Die Zahlungsregel behält ihre eigene Kategorie: sie kann auch ohne Vertrag
      // existieren (freie Planung). Beim Ableiten wird sie aus dem Vertrag vorbelegt.
      `ALTER TABLE vertrag ADD COLUMN kategorie_id TEXT`,
      // Bestandsverträge holen ihre Kategorie aus der abgeleiteten Zahlungsregel nach.
      // Ohne das trüge kein einziger vorhandener Vertrag eine Kategorie, und die
      // Kategorisierungs-Kette begänne erst beim nächsten neu erfassten zu wirken.
      //
      // WIEDERHOLBAR trotz UPDATE (siehe Invarianten): `WHERE kategorie_id IS NULL`
      // greift nach dem ersten Lauf nur noch dort, wo auch die Regel nichts hatte — und
      // schreibt dann wieder NULL. Ein zweiter Durchgang ändert also nichts. Bewusst
      // setzt es NUR leere Felder: eine am Vertrag gepflegte Kategorie darf eine
      // wiederholte Migration nicht überschreiben.
      `UPDATE vertrag SET kategorie_id = (
         SELECT r.kategorie_id FROM zahlungsregel r
          WHERE r.vertrag_id = vertrag.id AND r.kategorie_id IS NOT NULL
          LIMIT 1
       ) WHERE kategorie_id IS NULL`,
    ],
  },
  {
    version: 24, // Kategorie-Festlegungen: das dünne Overlay über der Erkennung
    sql: [
      // Empfängermuster → Kategorie, sonst nichts. Bewusst KEINE Betragsspanne und kein
      // Zeitraum wie bei der Vertragserkennung: die trifft Identität und muss eng sein,
      // eine Kategorie ist eine Klasse (Lebensmittel kosten mal 8 € und mal 190 €).
      //
      // Das Muster ist der Primärschlüssel. Zwei Festlegungen auf denselben Text wären
      // keine zwei Aussagen, sondern eine geänderte — und ein zweites Festlegen soll die
      // erste ersetzen, nicht danebenliegen.
      `CREATE TABLE IF NOT EXISTS kategorie_festlegung (
        muster       TEXT PRIMARY KEY,
        kategorie_id TEXT NOT NULL,
        angelegt_am  TEXT NOT NULL
      )`,
    ],
  },
  {
    version: 25, // Vertrags-Kategorie NOCHMAL nachtragen — v23 hat es nicht überall getan
    sql: [
      // Auf der echten Datenbank stand nach v23 bei allen 16 Verträgen `kategorie_id`
      // auf NULL, obwohl jeder eine Zahlungsregel MIT Kategorie hatte. Die Erklärung ist
      // der Entwicklungsbetrieb: die laufende App hat Version 23 verbucht, als die
      // Migration erst aus dem `ALTER TABLE` bestand — der Nachtrag kam Minuten später
      // dazu und wurde nie ausgeführt, weil die Version schon stand.
      //
      // Die Regel „append-only, bestehende Versionen nie editieren" ist deshalb keine
      // Förmlichkeit: sie ist der Grund, warum die Reparatur hier steht und nicht in v23.
      //
      // Folge ohne diesen Nachtrag: die Vertragsstufe der Kategorisierungs-Kette wäre auf
      // dem echten Bestand weitgehend tot — ein guter Teil der geprüften Zahlungen fiel
      // durch auf das Modell, obwohl für sie eine getroffene Zuordnung existiert.
      //
      // Wiederholbar wie in v23: `WHERE kategorie_id IS NULL` greift nach dem ersten Lauf
      // nur noch dort, wo auch die Regel nichts hat, und schreibt wieder NULL.
      `UPDATE vertrag SET kategorie_id = (
         SELECT r.kategorie_id FROM zahlungsregel r
          WHERE r.vertrag_id = vertrag.id AND r.kategorie_id IS NOT NULL
          LIMIT 1
       ) WHERE kategorie_id IS NULL`,
    ],
  },
  {
    version: 26, // Bankzugang für den FinTS-Direktabruf
    sql: [
      // Ein hinterlegter Zugang — OHNE PIN. Die PIN lebt nur in der Sitzung und wird
      // weder hier noch sonstwo gespeichert; sie steht bei jeder Anmeldung neu im
      // Eingabefeld. Käme sie eines Tages doch in eine Aufbewahrung, dann in den
      // System-Schlüsselbund und nicht in diese Datei.
      //
      // `bankparameter` ist das serialisierte BankingInformation-Objekt der Bibliothek
      // (systemId + BPD + UPD). Es MUSS aufbewahrt werden: ohne es synchronisiert jede
      // Anmeldung von vorn — zwei zusätzliche Dialogrunden, und der Erstlauf zieht dabei
      // eher eine TAN. Es enthält Kontonummern und Inhabernamen, also nichts, was nicht
      // ohnehin in dieser Datenbank steht.
      `CREATE TABLE IF NOT EXISTS bankzugang (
        id               TEXT PRIMARY KEY,
        bezeichnung      TEXT NOT NULL,
        url              TEXT NOT NULL,
        blz              TEXT NOT NULL,
        benutzer         TEXT NOT NULL,
        kunden_id        TEXT,
        bankparameter    TEXT,
        tan_verfahren_id INTEGER,
        tan_medium       TEXT,
        angelegt_am      TEXT NOT NULL
      )`,
      // Welches Bankkonto auf welches Zahlungskonto der App zeigt.
      //
      // Der Schlüssel ist `kontonummer|unterkontomerkmal`, NIE die Kontonummer allein:
      // ein Institut meldet Girokonto und Depot unter derselben Nummer und trennt sie über
      // das Unterkontomerkmal, in dem der Produktname steht.
      //
      // `letzter_abruf_bis` trägt den fortlaufenden Abruf (S-6d): ab wo beim nächsten Mal
      // gelesen wird, statt jedes Mal alles zu holen.
      `CREATE TABLE IF NOT EXISTS bankkonto_zuordnung (
        zugang_id         TEXT NOT NULL,
        schluessel        TEXT NOT NULL,
        zahlungskonto_id  TEXT NOT NULL,
        letzter_abruf_bis TEXT,
        PRIMARY KEY (zugang_id, schluessel)
      )`,
    ],
  },
  {
    version: 27, // Was die Quellen mehr wissen, als bisher ankam
    sql: [
      // Von der BANK wird alles weggespeichert, was strukturiert ankommt — es kostet
      // nichts und fehlt sonst genau dann, wenn man es braucht. Bei der Datei wird
      // gewählt: `Mandatsreferenz` und `Analyse-Umsatzart` tragen, der Rest ist
      // Finanzgurus eigene Auswertung und gehört nicht in unseren Bestand.
      //
      // Der Anlass ist der Dublettenfinder: Gläubiger-ID PLUS Mandatsreferenz ist der
      // einzige von der Bank vergebene Schlüssel, den beide Quellen tragen — und die
      // Mandatsreferenz haben wir bisher weggeworfen, obwohl sie in einem nennenswerten
      // Teil der Zeilen steht.
      `ALTER TABLE umsatz ADD COLUMN gegenpartei_iban TEXT`,
      `ALTER TABLE umsatz ADD COLUMN mandatsreferenz TEXT`,
      `ALTER TABLE umsatz ADD COLUMN e2e_referenz TEXT`,
      `ALTER TABLE umsatz ADD COLUMN umsatzart TEXT`,
      `ALTER TABLE umsatz ADD COLUMN buchungsschluessel TEXT`,
      // Institutseigene Referenz aus dem Freitext (etwa `Ref. …`). Ausdrücklich
      // KEIN Schlüssel — im Spike waren von 64 nur 59 verschieden. Gespeichert wird sie,
      // damit sich am Bestand prüfen lässt, ob sie über mehrere Abrufe stabil bleibt.
      `ALTER TABLE umsatz ADD COLUMN bank_referenz TEXT`,
    ],
  },
  {
    version: 28, // Dublettenverdacht an der Buchung
    sql: [
      // Der Dublettenfinder kennt drei Urteile. „identisch" legt nichts an, sondern
      // ergänzt die vorhandene Zeile; „verschieden" legt an. Dazwischen liegt der
      // Verdacht: die Zeile wird angelegt UND zeigt auf den vermuteten Zwilling, damit
      // die Durchsicht entscheidet statt der Automatik.
      //
      // Warum als eigene Version und nicht in v27 hineingeschrieben, die aus derselben
      // Stunde stammt: die App lief währenddessen. Eine laufende App kann eine Version
      // verbuchen, bevor alle Statements drinstehen — dann liefe der Nachtrag NIE
      // (passiert bei v23, siehe v25). Append-only ist deshalb keine Förmlichkeit.
      `ALTER TABLE umsatz ADD COLUMN verdacht_auf_id TEXT`,
      `ALTER TABLE umsatz ADD COLUMN verdacht_gruende TEXT`,
    ],
  },
  {
    version: 29, // Der Kontostand, den die BANK meldet
    sql: [
      // Bis hierher rechnet die App ihren Kontostand allein aus dem, was sie kennt:
      // Anfangsbestand plus die Buchungen, die es hereingeschafft haben. Fehlt eine,
      // stimmt die Zahl trotzdem — sie ist ja in sich schluessig. Genau das ist das
      // Problem: es gab keine zweite, unabhaengige Aussage, gegen die sich das pruefen
      // liesse. Eine verworfene Bankzeile fiel deshalb erst Wochen spaeter auf.
      //
      // FinTS liefert den echten Saldo (HKSAL), und der Adapter kann ihn laengst — er
      // wurde bisher nur beim Anlegen eines Kontos benutzt. Ab jetzt wird er bei jedem
      // Abruf mitgeholt und hier abgelegt, mit dem Stichtag der Bank. Die Differenz
      // daraus ist die Garantie: null heisst beweisbar synchron, alles andere ist eine
      // Ansage, dass etwas fehlt oder doppelt ist.
      //
      // An der Zuordnung und nicht am Zahlungskonto: es ist die Aussage der BANK ueber
      // ein verknuepftes Konto, kein Stammdatum der App. Offline-Konten haben so etwas
      // schlicht nicht.
      `ALTER TABLE bankkonto_zuordnung ADD COLUMN bank_saldo INTEGER`,
      `ALTER TABLE bankkonto_zuordnung ADD COLUMN bank_saldo_datum TEXT`,
    ],
  },
  {
    version: 30, // Budgets: zwei Arten in EINEM Aggregat — die neuen Spalten und der Umbau
    sql: [
      // Bis hierher gab es drei Arten in zwei Tabellen: `budget` (Rahmen je Periode
      // monatlich/jährlich) und `topf` (Puffer mit Schätzbetrag+Frist, Spartopf mit
      // Zuführung+Sparziel). Alle drei beantworten dieselbe Frage — „was lege ich
      // monatlich für X zurück?" — und unterscheiden sich nur darin, ob der Rest zum
      // Monatsersten verfällt. Genau das bleibt übrig: `art` = monatlich | aufbauend.
      //
      // Neu ist die Konto-Bindung: ein aufbauendes Budget ohne Konto ist eine Zahl ohne
      // Deckung. Bestandsbudgets bekommen unten das Konto, über das am meisten gebucht
      // wurde — eine Vorbelegung, keine Aussage; sie ist in der Maske änderbar.
      `ALTER TABLE budget ADD COLUMN konto_id TEXT`,
      `ALTER TABLE budget ADD COLUMN betrag_pro_monat INTEGER`,
      `ALTER TABLE budget ADD COLUMN art TEXT`,
      `ALTER TABLE budget ADD COLUMN start TEXT`,

      // Datenumbau, deshalb streng wiederholbar formuliert: jedes UPDATE trifft nur
      // Zeilen, die den Wert noch NICHT tragen. Ein zweiter Lauf ändert nichts mehr.
      // (Migrationen laufen ohne Transaktion — siehe CLAUDE.md „Invarianten".)
      `UPDATE budget SET betrag_pro_monat = CASE periode WHEN 'jaehrlich' THEN CAST(ROUND(rahmen / 12.0) AS INTEGER) ELSE rahmen END WHERE betrag_pro_monat IS NULL`,
      `UPDATE budget SET art = 'monatlich' WHERE art IS NULL`,
      // Fester Stichtag statt „heute": eine Migration muss bei jedem Lauf dasselbe tun.
      `UPDATE budget SET start = '2026-08-01' WHERE start IS NULL`,
      // Das meistgenutzte Konto, nicht das alphabetisch erste: „Depot" stand sonst vor
      // „Girokonto" und hätte jedem Haushaltsbudget das falsche Konto verpasst.
      // Die ID als zweites Sortierkriterium hält das Ergebnis bei Gleichstand stabil.
      `UPDATE budget SET konto_id = (SELECT konto_id FROM ist_buchung GROUP BY konto_id ORDER BY COUNT(*) DESC, konto_id LIMIT 1) WHERE konto_id IS NULL`,
      // Rückfall für eine Datenbank ohne Buchungen: irgendein Girokonto, sonst irgendeins.
      `UPDATE budget SET konto_id = (SELECT id FROM zahlungskonto WHERE typ = 'Giro' ORDER BY bezeichnung LIMIT 1) WHERE konto_id IS NULL`,
      `UPDATE budget SET konto_id = (SELECT id FROM zahlungskonto ORDER BY bezeichnung LIMIT 1) WHERE konto_id IS NULL`,
    ],
  },
  {
    version: 31, // … und erst danach abräumen
    sql: [
      // Warum getrennt von v30 und nicht in einer Version: v30 LIEST `periode` und
      // `rahmen`. Stünde das Abräumen daneben und bräche der Lauf dazwischen ab, liefe
      // v30 beim nächsten Start erneut — dann gegen eine Tabelle, der die gelesenen
      // Spalten fehlen. SQLite prüft die Spaltennamen beim Parsen, das `WHERE … IS NULL`
      // rettet nichts, und die App käme nicht mehr hoch. Als eigene Version ist v30
      // abgeschlossen, bevor v31 ihm die Grundlage entzieht.
      `ALTER TABLE budget DROP COLUMN rahmen`,
      `ALTER TABLE budget DROP COLUMN periode`,

      // ALPHA (siehe CLAUDE.md): weggenommen wird nur, was nachweislich leer ist. Geprüft
      // am 2026-08-19 gegen den echten Bestand: `topf` trug 8 Zeilen, alle vom Typ
      // „ersatz" — Altbestand, den `alle()` seit v18 herausfiltert, für den Code also
      // längst nicht mehr existent. Lebende Töpfe (puffer/spartopf): 0. Ist-Buchungen mit
      // `verwendung_topf_id`: 0. Es geht nichts verloren.
      `DROP TABLE IF EXISTS topf`,
      // Die „Verwendung" (ADR-0003, explizit benanntes Gegenkonto) hatte genau einen
      // Fall — die Topf-Entnahme. Ohne Töpfe ist die Spalte ein leeres Konzept.
      `ALTER TABLE ist_buchung DROP COLUMN verwendung_topf_id`,
    ],
  },
  {
    version: 32, // Nicht jeder Vertrag ist ein Abo
    sql: [
      // Arbeitsvertrag, Mietvertrag, Kindergeld: wiederkehrende Zahlungen mit Fristen,
      // aber niemand sucht dort die nächste Gelegenheit auszusteigen. Bis hierher bekam
      // ein Arbeitsvertrag ohne Mindestlaufzeit dieselbe Behandlung wie ein Abo
      // („heute kündbar, bald!") und stand in der Warnung, die den kündbaren Verträgen
      // gehört. Bestand bleibt „abo" — das war die bisherige Annahme, und sie stimmt
      // für die Mehrheit.
      `ALTER TABLE vertrag ADD COLUMN art TEXT NOT NULL DEFAULT 'abo'`,
    ],
  },
  {
    version: 33, // Verwaiste Umsätze: „verbucht", aber die Buchung gibt es nicht mehr
    sql: [
      // Wer eine Buchung über die Sammelbearbeitung entfernte, liess ihren Umsatz auf
      // „verbucht" stehen — mit einer istbuchung_id, die ins Leere zeigte. Das ist ein
      // Widerspruch in den Daten, und er wurde sichtbar, als die Dublettenprüfung in den
      // Auszug wanderte: sie mahnte Zeilen an, die längst entfernt waren.
      //
      // Der Zielzustand ist derselbe, den der reparierte Use-Case ab jetzt herstellt:
      // `verworfen` ohne Buchungsbezug. Nicht `neu` — diese Zeilen wurden bewusst
      // weggeworfen, sie gehören nicht zurück in den Stapel. In der Datenbank bleiben
      // sie: „das habe ich schon einmal weggeworfen" ist die Auskunft, die der nächste
      // Import braucht (`bestandsSchluessel` liest sie unabhängig vom Status).
      //
      // Wiederholbar: nach dem ersten Lauf trifft die WHERE-Bedingung nichts mehr.
      `UPDATE umsatz
          SET status = 'verworfen', istbuchung_id = NULL
        WHERE status = 'verbucht'
          AND (istbuchung_id IS NULL
               OR istbuchung_id NOT IN (SELECT id FROM ist_buchung))`,
    ],
  },
  {
    version: 34, // „Kein Duplikat" — die Entscheidung von Hand braucht einen Platz
    sql: [
      // Die Dublettenprüfung läuft bei JEDEM Hinsehen neu. Ohne diese Tabelle käme
      // dieselbe Fehleinschätzung nach jedem Neuladen wieder, und die einzige Abhilfe
      // wäre, eine der beiden richtigen Buchungen zu löschen.
      //
      // Gespeichert wird das PAAR, nicht die Buchung: dass A nicht dasselbe ist wie B,
      // sagt nichts darüber, ob A dasselbe ist wie C. Die beiden Spalten sind aufsteigend
      // sortiert, damit der Primärschlüssel in beide Richtungen greift — sortiert wird im
      // Use-Case, die Datenbank kann das nicht erzwingen.
      //
      // Kein FOREIGN KEY: verschwindet ein Umsatz, steht hier eine Zeile ohne Wirkung,
      // und die ist harmloser als ein Löschweg, der an einer Freigabe scheitert.
      `CREATE TABLE IF NOT EXISTS dubletten_freigabe (
         umsatz_a TEXT NOT NULL,
         umsatz_b TEXT NOT NULL,
         angelegt TEXT NOT NULL,
         PRIMARY KEY (umsatz_a, umsatz_b)
       )`,
    ],
  },
  {
    version: 35, // Kontostands-Anker: was an einem Stichtag wirklich da war
    sql: [
      // Bisher stand der von der Bank gemeldete Saldo an der Kontozuordnung und wurde bei
      // JEDEM Abruf überschrieben. Damit ist die Frage „stimmt mein Konto?" mit einer Zahl
      // zu beantworten, die Frage „seit wann nicht mehr?" mit gar nichts — und die zweite
      // ist die nützlichere: aus einer mehrjährigen Historie werden zwei Wochen.
      //
      // Ein Anker ist eine BEOBACHTUNG, kein Rechenergebnis. Er wird deshalb nie ungültig
      // und braucht keine Invalidierung, wenn jemand nachträglich eine Buchung davor
      // einfügt — was sich ändert, ist die Differenz, und genau die will man sehen.
      //
      // Zwei Herkünfte: 'bank' (gemeldet) und 'hand' (Kassensturz beim Bargeld). Deshalb
      // im Schlüssel: an einem Tag kann beides vorkommen.
      `CREATE TABLE IF NOT EXISTS kontostand_anker (
         konto_id   TEXT    NOT NULL,
         datum      TEXT    NOT NULL,
         herkunft   TEXT    NOT NULL,
         betrag     INTEGER NOT NULL,
         erfasst_am TEXT    NOT NULL,
         PRIMARY KEY (konto_id, datum, herkunft)
       )`,
      // Der zuletzt gemeldete Stand wird zum ersten Anker — sonst begänne die Historie
      // bei null und die erste brauchbare Aussage käme erst nach dem übernächsten Abruf.
      // `INSERT OR IGNORE` macht das Statement wiederholbar.
      `INSERT OR IGNORE INTO kontostand_anker (konto_id, datum, herkunft, betrag, erfasst_am)
       SELECT zahlungskonto_id, bank_saldo_datum, 'bank', bank_saldo, bank_saldo_datum
         FROM bankkonto_zuordnung
        WHERE bank_saldo IS NOT NULL AND bank_saldo_datum IS NOT NULL`,
    ],
  },
  {
    version: 36, // … und erst danach die alten Spalten abräumen
    sql: [
      // Getrennte Version, weil v35 sie LIEST. Stünde beides zusammen und der Lauf bräche
      // dazwischen ab, liefe v35 beim nächsten Start gegen die fehlenden Spalten — SQLite
      // prüft Spaltennamen beim Parsen, da rettet keine WHERE-Bedingung.
      `ALTER TABLE bankkonto_zuordnung DROP COLUMN bank_saldo`,
      `ALTER TABLE bankkonto_zuordnung DROP COLUMN bank_saldo_datum`,
    ],
  },
  {
    version: 37, // Bankfähigkeitsprofil — was die Bank kann, aufbewahrt statt weggeworfen
    sql: [
      // Die Bank meldet bei jedem Dialog mit, was sie kann: wie weit sie Umsätze vorhält,
      // welche Formate sie kennt, welche TAN-Verfahren es gibt, was sie je Konto freigibt.
      // Das steckte bisher im `bankparameter`-Blob der Bibliothek, aus dem wir genau einen
      // Wert holten und den Rest verwarfen — und der Blob ist für die Anwendungsschicht
      // nicht lesbar. Hier steht dasselbe in unseren eigenen Begriffen, als JSON.
      //
      // Als Spalte und nicht als Tabelle, weil das Profil immer als Ganzes gelesen wird
      // und nie Gegenstand einer Abfrage ist. Wird es das, ist die Tabelle eine spätere
      // Migration und kein verlorener Aufwand.
      `ALTER TABLE bankzugang ADD COLUMN profil TEXT`,
      // Welches Umsatzformat für dieses Konto zuletzt getragen hat. Wir fragen CAMT zuerst
      // und fallen auf MT940 zurück; wo der Rückfall schon einmal nötig war, spart der
      // Vermerk beim nächsten Mal eine ergebnislose Runde zur Bank.
      `ALTER TABLE bankkonto_zuordnung ADD COLUMN letztes_format TEXT`,
    ],
  },
  {
    version: 38, // Depots — Beobachtungen statt Buchungen
    sql: [
      // Ein Depot ist ausdrücklich KEIN `zahlungskonto`. Ein Zahlungskonto hat einen
      // Anfangsbestand und Buchungen, aus denen sich sein Stand ergibt; ändert sich der
      // Stand, ist etwas geflossen. Ein Depot hat einen Wert, der sich täglich ändert,
      // ohne dass etwas passiert wäre — er ist nicht liquide, belastet kein Budget und
      // gehört in keine Liquiditätsprojektion.
      //
      // Der Unterschied ist nicht theoretisch: `liquideMittel()` summiert die Salden ALLER
      // Konten ohne Typprüfung. Ein Depot dort einzureihen hiesse, es an jeder künftigen
      // Auswertung wieder ausnehmen zu müssen — und einmal wird es vergessen.
      `CREATE TABLE IF NOT EXISTS depot (
         id          TEXT PRIMARY KEY,
         zugang_id   TEXT NOT NULL,
         schluessel  TEXT NOT NULL,
         bezeichnung TEXT NOT NULL,
         waehrung    TEXT,
         UNIQUE (zugang_id, schluessel)
       )`,
      // Die Wertreihe. Ein Eintrag je Stichtag, nicht ein überschriebener Wert: die Frage
      // „wie hat es sich entwickelt" ist die einzige, die ein Depot überhaupt beantworten
      // kann, und sie braucht die Geschichte.
      `CREATE TABLE IF NOT EXISTS depotwert (
         depot_id    TEXT    NOT NULL,
         stichtag    TEXT    NOT NULL,
         gesamtwert  INTEGER NOT NULL,
         erfasst_am  TEXT    NOT NULL,
         PRIMARY KEY (depot_id, stichtag)
       )`,
      // Die Positionen zum Stichtag. `stueck`, `kurs` und `einstand_kurs` stehen bewusst
      // als REAL da und nicht als INTEGER: das eine ist eine Menge (Fondsanteile haben
      // Nachkommastellen), die anderen sind Notierungen der Bank mit oft vier
      // Nachkommastellen. In Cent gepresst verlören sie still an Genauigkeit. `wert` ist
      // dagegen Geld und damit Integer Cent wie überall sonst; gerechnet wird nur damit.
      //
      // `kennung` ist der Schlüssel innerhalb eines Stichtags: ISIN, sonst WKN, sonst
      // Name, sonst die laufende Nummer. Nicht (isin, name) als zusammengesetzter
      // Schlüssel — in SQLite gelten NULL-Werte innerhalb eines Primärschlüssels
      // paarweise als VERSCHIEDEN, zwei Positionen ohne beides landeten also doppelt in
      // der Tabelle, und zwar bei jedem Abruf erneut.
      `CREATE TABLE IF NOT EXISTS depotposition (
         depot_id       TEXT NOT NULL,
         stichtag       TEXT NOT NULL,
         kennung        TEXT NOT NULL,
         isin           TEXT,
         wkn            TEXT,
         name           TEXT,
         stueck         REAL,
         kurs           REAL,
         wert           INTEGER,
         waehrung       TEXT,
         einstand_datum TEXT,
         einstand_kurs  REAL,
         PRIMARY KEY (depot_id, stichtag, kennung)
       )`,
    ],
  },
  {
    version: 39, // Reparatur von v38 — `depotposition` neu, mit `kennung`
    sql: [
      // v38 legte die Tabelle zunächst mit `PRIMARY KEY (depot_id, stichtag, isin, name)`
      // an. Das ist falsch: in SQLite gelten NULL-Werte innerhalb eines Primärschlüssels
      // paarweise als VERSCHIEDEN, zwei Positionen ohne ISIN und ohne Namen landeten also
      // bei jedem Abruf erneut in der Tabelle.
      //
      // Der Fehler wurde in v38 SELBST korrigiert, statt eine neue Version anzuhängen —
      // gegen die Regel oben in dieser Datei. Wo v38 zu dem Zeitpunkt schon gelaufen war,
      // wurde sie als erledigt vermerkt und die Korrektur nie ausgeführt; der erste
      // Depotabruf scheiterte dort mit „table depotposition has no column named kennung".
      // Genau dafür gibt es die Regel: eine Reparatur ist eine NEUE Version.
      //
      // Neu anlegen statt ALTER, weil SQLite den Primärschlüssel nicht ändern kann. Der
      // Verlust ist keiner: die Tabelle hält Beobachtungen eines Stichtags, und der
      // nächste Abruf schreibt sie vollständig neu. Beide Ausgangslagen enden hier
      // gleich — die mit und die ohne `kennung`.
      `DROP TABLE IF EXISTS depotposition`,
      `CREATE TABLE IF NOT EXISTS depotposition (
         depot_id       TEXT NOT NULL,
         stichtag       TEXT NOT NULL,
         kennung        TEXT NOT NULL,
         isin           TEXT,
         wkn            TEXT,
         name           TEXT,
         stueck         REAL,
         kurs           REAL,
         wert           INTEGER,
         waehrung       TEXT,
         einstand_datum TEXT,
         einstand_kurs  REAL,
         PRIMARY KEY (depot_id, stichtag, kennung)
       )`,
    ],
  },
  {
    version: 40, // Kontoklasse — wofür ein Konto da ist, und ob sein Geld verfügbar ist
    sql: [
      // Der Kontotyp sagt, WAS ein Konto ist (Giro, Tagesgeld). Die Klasse sagt, welche
      // Rolle es spielt — und daraus folgt, ob sein Geld zu den liquiden Mitteln zählt.
      // Zwei Fragen, die sich nicht decken: dasselbe Tagesgeldkonto kann Alltagsreserve
      // oder zweckgebundene Rücklage sein, ohne dass sich sein Typ ändert.
      //
      // Bis hierher summierte `liquideMittel()` alle Salden ohne Unterschied, und ein
      // Depot zählte als Bargeld.
      `ALTER TABLE zahlungskonto ADD COLUMN klasse TEXT`,
      // Vorbelegung aus dem Typ — nur ein Vorschlag, überschreibbar in der Oberfläche.
      // Ein Depot ist offensichtlich nicht verfügbar; bei allem anderen ist „verfügbar"
      // die harmlosere Annahme, weil sie den bisherigen Stand fortschreibt.
      //
      // `WHERE klasse IS NULL` statt einer Scheintransaktion: so ist das Statement
      // wiederholbar, und ein zweiter Lauf überschreibt keine Wahl des Nutzers.
      `UPDATE zahlungskonto SET klasse = 'vorsorge' WHERE klasse IS NULL AND typ = 'Depot'`,
      `UPDATE zahlungskonto SET klasse = 'liquide'  WHERE klasse IS NULL`,
    ],
  },
  {
    version: 41, // Prüfmarker — „das hier sollte ich mir ansehen"
    sql: [
      // „Neu" ist keine Eigenschaft der Buchung, sondern eine Beziehung zwischen ihr und
      // dem Nutzer: noch nicht angeschaut. Die Herkunft steht längst da (`umsatz.laufId`
      // → `import_lauf`, mit Zeitpunkt und Quelle) und beantwortet die Frage nicht — sie
      // sagt, woher die Zeile kam, nicht ob jemand sie gesehen hat.
      //
      // Ein Zeitstempel „zuletzt gesehen" in `einstellung` wäre billiger gewesen, kann
      // aber nur ALLES auf einmal abräumen. Gebraucht wird beides einzeln: eine Zeile
      // wegklicken, und eine andere von Hand zum Prüfen vormerken. Das geht nur an der
      // Buchung.
      //
      // Kein DEFAULT 1: was schon im Bestand liegt, ist angesehen. Sonst trüge nach der
      // Migration jede Zeile den Marker, und ein Merker, der überall steht, sagt nichts.
      `ALTER TABLE ist_buchung ADD COLUMN zu_pruefen INTEGER NOT NULL DEFAULT 0`,
    ],
  },
  {
    version: 42, // Ein Lauf weiss, WOHER er kam — Zugang, Konto und Format
    sql: [
      // Bisher stand der Zusammenhang nur im `dateiname`, als Fliesstext nach dem Muster
      // „<Bank> · <Konto> · <von> bis <bis>". Lesbar für Menschen, unbrauchbar für alles
      // andere — wer die Läufe EINES Zugangs oder EINES Kontos sehen will, müsste den Text
      // zerlegen und bei jeder Umbenennung neu raten.
      //
      // Der Bezug wird bewusst NICHT über die Umsätze hergeleitet. Das ginge für Läufe
      // mit Ergebnis, aber gerade die interessanten haben oft keines: von den bisherigen
      // Abrufen brachte die Mehrzahl keine einzige neue Zeile, weil der Rückgriff
      // dieselben Tage nochmal holt. Genau diese Läufe fielen aus jeder Auswertung
      // heraus — „was habe ich wann abgefragt" bliebe unbeantwortbar.
      `ALTER TABLE import_lauf ADD COLUMN zugang_id TEXT`,
      `ALTER TABLE import_lauf ADD COLUMN zahlungskonto_id TEXT`,
      // Welches Umsatzformat getragen hat („CAMT" oder „MT940"). Die Frage „warum kamen
      // bei diesem Abruf nur 500 Zeilen" ist ohne diese Angabe nicht zu beantworten: die
      // beiden Formate haben verschiedene Grenzen, und welches lief, wusste hinterher
      // niemand mehr.
      `ALTER TABLE import_lauf ADD COLUMN format TEXT`,
      // Was die Bank an Zeilen hergab, bevor die Dublettenprüfung darüberlief. `eingelesen`
      // zählt schon dasselbe — aber nur, solange niemand die Bedeutung verschiebt. Diese
      // Spalte hält fest, ob der Abruf an eine ANZAHLGRENZE gestossen ist: ein Lauf, der
      // bei genau 500 endet, sieht sonst aus wie ein vollständiger.
      `ALTER TABLE import_lauf ADD COLUMN abgeschnitten INTEGER NOT NULL DEFAULT 0`,
      //
      // Für den BESTAND wird nichts geraten. Die vorhandenen Läufe tragen ihren Zugang im
      // Dateinamen, und ein Parser darüber wäre genau die Textraterei, die diese Migration
      // abschafft. Sie bleiben ohne Bezug; die Ansichten müssen das ohnehin aushalten,
      // weil auch künftig Dateiimporte ohne Zugang entstehen.
    ],
  },
  {
    version: 43, // Umsatzformat je Konto WÄHLBAR, nicht nur gelernt
    sql: [
      // `letztes_format` daneben ist ein GEDÄCHTNIS: es dreht die Reihenfolge der beiden
      // Versuche um, damit die absehbar vergebliche erste Runde entfällt. Es schliesst
      // nichts aus — der zweite Versuch bleibt, und ein Institut, das CAMT nachrüstet,
      // kommt von selbst wieder darauf.
      //
      // Diese Spalte ist eine FESTLEGUNG. Sie wird gebraucht, weil das Gedächtnis genau
      // dann nicht greift, wenn man es am nötigsten hätte: liefert der erste Versuch
      // etwas — und sei es eine von der Bank gedeckelte Teilmenge —, gilt er als
      // erfolgreich und der zweite läuft nie. Wer den anderen Weg sehen will, muss den
      // ersten ausschliessen können.
      //
      // Am KONTO und nicht am Zugang: dieselbe Bank kann sich je Konto unterschiedlich
      // verhalten, und eine Festlegung, die alle Konten mitzieht, ist beim Nachjustieren
      // im Weg. Leer heisst „automatisch" — das bisherige Verhalten.
      `ALTER TABLE bankkonto_zuordnung ADD COLUMN format_wahl TEXT`,
    ],
  },
  {
    version: 44, // Der Beleg und was wir daraus gemacht haben — zwei Tabellen statt einer
    sql: [
      // WARUM DAS AUSEINANDERGEHT. `umsatz` trug dreierlei in einer Zeile: die Rohdaten,
      // wie die Quelle sie lieferte; die Zuordnung zu Lauf und Konto; und den Zustand
      // unserer Verarbeitung (Status, erzeugte Buchung, Kategorievorschlag). Das erste
      // darf sich nie ändern, das letzte ändert sich bei jeder Durchsicht — in einer
      // Tabelle ist beides nur durch Disziplin getrennt, und Disziplin hält keinen
      // Randfall aus.
      //
      // Es ist NICHT die Kardinalität, die hier trennt: 1:1 gehörte nach Lehrbuch in eine
      // Tabelle. Es ist der Lebenszyklus. Die Probe darauf ist „auf den Stand der Quelle
      // zurücksetzen": das wird jetzt ein DELETE auf einer Tabelle, und die Rohzeile hat
      // es nie gemerkt.
      `CREATE TABLE IF NOT EXISTS umsatz_roh (
         id                 TEXT    PRIMARY KEY,
         lauf_id            TEXT    NOT NULL REFERENCES import_lauf(id),
         format             TEXT,
         buchungstag        TEXT    NOT NULL,
         valuta             TEXT,
         betrag             INTEGER NOT NULL,
         waehrung           TEXT    NOT NULL,
         gegenpartei        TEXT    NOT NULL,
         gegenpartei_iban   TEXT,
         verwendungszweck   TEXT    NOT NULL,
         glaeubiger_id      TEXT,
         mandatsreferenz    TEXT,
         e2e_referenz       TEXT,
         umsatzart          TEXT,
         buchungsschluessel TEXT,
         bank_referenz      TEXT,
         roh_hash           TEXT    NOT NULL,
         native_id          TEXT
       )`,

      // `istbuchung_id` trägt bewusst KEIN ON DELETE CASCADE: verschwindet eine Buchung,
      // soll die Importzeile bleiben und wieder verbuchbar werden — nicht mitsterben.
      // SET NULL allein reicht dafür nicht, der Status müsste mit; das erledigt der
      // Anwendungscode beim Verwerfen. Der FK verhindert hier vor allem den stummen
      // Widerspruch „verbucht, aber es gibt nichts".
      // `zahlungskonto_id` steht hier und NICHT beim Beleg, obwohl man es zuerst dort
      // sucht. Die Quelle liefert eine IBAN oder Kontonummer — das ist Beleg. WELCHES
      // unserer Konten damit gemeint ist, ist unsere Zuordnung: bei einer Datei entsteht
      // sie über den Konto-Match, und beim Verbuchen lässt der Dialog sie ändern. Etwas,
      // das der Mensch korrigieren darf, ist kein Beleg.
      `CREATE TABLE IF NOT EXISTS umsatz_verarbeitung (
         umsatz_id              TEXT PRIMARY KEY REFERENCES umsatz_roh(id) ON DELETE CASCADE,
         zahlungskonto_id       TEXT NOT NULL REFERENCES zahlungskonto(id),
         status                 TEXT NOT NULL,
         istbuchung_id          TEXT REFERENCES ist_buchung(id) ON DELETE SET NULL,
         vorschlag_kategorie_id TEXT,
         vorschlag_charakter    TEXT,
         vorschlag_quelle       TEXT,
         verdacht_auf_id        TEXT,
         verdacht_gruende       TEXT,
         geaendert_am           TEXT NOT NULL
       )`,

      // WIDERSPRUCH AUFLÖSEN, BEVOR DER FK IHN VERBIETET. Im Bestand stehen Zeilen auf
      // „verbucht", deren Buchung es nicht mehr gibt — der Zustand, den `herkunftsicht`
      // heute aufdeckt und der beim Löschen importierter Zeilen entstand. Mit dem FK
      // scheiterte das Kopieren daran.
      //
      // Sie werden NICHT gelöscht und nicht stillschweigend auf „verworfen" gesetzt,
      // sondern auf „neu" zurückgestellt: dann stehen sie wieder in der Durchsicht, und
      // die Entscheidung trifft der Mensch. Sichtbar statt beruhigend.
      `-- @wennTabelle umsatz
       UPDATE umsatz SET status = 'neu', istbuchung_id = NULL
       WHERE istbuchung_id IS NOT NULL
         AND istbuchung_id NOT IN (SELECT id FROM ist_buchung)`,

      `-- @wennTabelle umsatz
       INSERT OR IGNORE INTO umsatz_roh (
         id, lauf_id, buchungstag, valuta, betrag, waehrung,
         gegenpartei, gegenpartei_iban, verwendungszweck, glaeubiger_id, mandatsreferenz,
         e2e_referenz, umsatzart, buchungsschluessel, bank_referenz, roh_hash, native_id)
       SELECT id, lauf_id, buchungstag, valuta, betrag, waehrung,
         gegenpartei, gegenpartei_iban, verwendungszweck, glaeubiger_id, mandatsreferenz,
         e2e_referenz, umsatzart, buchungsschluessel, bank_referenz, roh_hash, native_id
       FROM umsatz`,

      // `geaendert_am` bekommt beim Übernehmen den Zeitpunkt des Laufs, nicht „jetzt":
      // ein Bestandsstand ist nicht dadurch frisch, dass er migriert wurde.
      `-- @wennTabelle umsatz
       INSERT OR IGNORE INTO umsatz_verarbeitung (
         umsatz_id, zahlungskonto_id, status, istbuchung_id, vorschlag_kategorie_id,
         vorschlag_charakter, vorschlag_quelle, verdacht_auf_id, verdacht_gruende, geaendert_am)
       SELECT u.id, u.zahlungskonto_id, u.status, u.istbuchung_id, u.vorschlag_kategorie_id,
         u.vorschlag_charakter, u.vorschlag_quelle, u.verdacht_auf_id, u.verdacht_gruende,
         COALESCE(l.zeitpunkt, u.buchungstag)
       FROM umsatz u LEFT JOIN import_lauf l ON l.id = u.lauf_id`,

      `DROP TABLE IF EXISTS umsatz`,

      `CREATE INDEX IF NOT EXISTS ix_umsatz_roh_hash ON umsatz_roh (roh_hash)`,
      `CREATE INDEX IF NOT EXISTS ix_umsatz_roh_native ON umsatz_roh (native_id) WHERE native_id IS NOT NULL`,
      `CREATE INDEX IF NOT EXISTS ix_umsatz_verarbeitung_konto ON umsatz_verarbeitung (zahlungskonto_id)`,
      `CREATE INDEX IF NOT EXISTS ix_umsatz_roh_lauf ON umsatz_roh (lauf_id)`,
      `CREATE INDEX IF NOT EXISTS ix_umsatz_roh_glaeubiger ON umsatz_roh (glaeubiger_id) WHERE glaeubiger_id IS NOT NULL`,
      // Die Inbox fragt nach offenen Zeilen, der Detail-Join nach der Buchung.
      `CREATE INDEX IF NOT EXISTS ix_umsatz_verarbeitung_status ON umsatz_verarbeitung (status)`,
      `CREATE INDEX IF NOT EXISTS ix_umsatz_verarbeitung_buchung ON umsatz_verarbeitung (istbuchung_id) WHERE istbuchung_id IS NOT NULL`,
    ],
  },
  {
    version: 45, // Der gespeicherte Dublettenverdacht war tot — und widersprach dem gerechneten
    sql: [
      // WARUM DAS WEGFÄLLT UND NICHTS AN SEINE STELLE TRITT. Der Import schrieb an jede
      // Zeile, worauf sie vermutlich zeigt. Gelesen hat das nie jemand: sämtliche
      // Dublettenanzeigen rechnen beim HINSEHEN (`ledgerVerdacht`, `entwurfVerdacht`,
      // `stapelVerdacht` in `dublettensicht.ts`), und der Kopfkommentar dort begründet
      // auch, warum — ein beim Import angeschriebener Verdacht gilt für den Stand von
      // damals, und was später aus einer anderen Quelle dazukam, würde ihn nie
      // korrigieren.
      //
      // Zwei Wahrheiten über dieselbe Frage, von denen eine niemand liest und die andere
      // recht hat: da ist Wegnehmen die Antwort und keine neue Tabelle.
      `ALTER TABLE umsatz_verarbeitung DROP COLUMN verdacht_auf_id`,
      `ALTER TABLE umsatz_verarbeitung DROP COLUMN verdacht_gruende`,

      // Die FREIGABE bleibt: „diese beiden sind nicht dasselbe" ist eine Entscheidung des
      // Menschen und aus den Daten nicht wiederherstellbar. Sie bekommt nur endlich
      // Fremdschlüssel — bisher blieben verwaiste Paare nach einem Löschen stehen und
      // griffen beim nächsten Import nicht mehr, weil die neue Zeile eine neue ID hat.
      // Am Bestand geprüft: es gibt keine verwaisten Paare, die Constraints halten.
      `CREATE TABLE IF NOT EXISTS dubletten_freigabe_neu (
         umsatz_a TEXT NOT NULL REFERENCES umsatz_roh(id) ON DELETE CASCADE,
         umsatz_b TEXT NOT NULL REFERENCES umsatz_roh(id) ON DELETE CASCADE,
         angelegt TEXT NOT NULL,
         PRIMARY KEY (umsatz_a, umsatz_b)
       )`,
      `-- @wennTabelle dubletten_freigabe
       INSERT OR IGNORE INTO dubletten_freigabe_neu (umsatz_a, umsatz_b, angelegt)
       SELECT f.umsatz_a, f.umsatz_b, f.angelegt FROM dubletten_freigabe f
       WHERE f.umsatz_a IN (SELECT id FROM umsatz_roh)
         AND f.umsatz_b IN (SELECT id FROM umsatz_roh)`,
      `DROP TABLE IF EXISTS dubletten_freigabe`,
      // Beim zweiten Durchgang ist die Zwischentabelle schon umbenannt — ohne die
      // Bedingung scheiterte das RENAME an „no such table".
      `-- @wennTabelle dubletten_freigabe_neu
       ALTER TABLE dubletten_freigabe_neu RENAME TO dubletten_freigabe`,
    ],
  },
  {
    version: 46, // Der Dedup-Griff ins Ledger lief als Tabellen-Scan
    sql: [
      // `bestandsSchluessel` fragt bei JEDEM Import auch die Roh-Hashes der verbuchten
      // Ist-Buchungen ab — die decken den Fall ab, dass die Umsatz-Zeile längst
      // aufgeräumt ist. Ohne Index war das ein SCAN über das ganze Ledger, und das Ledger
      // wächst monoton, während der Import gleich teuer bleiben sollte.
      //
      // Teilindex: Buchungen ohne Roh-Hash sind alle von Hand erfassten, und die
      // interessieren beim Dedup nie. Der Index trägt damit nur, was gefragt wird.
      `CREATE INDEX IF NOT EXISTS ix_ist_buchung_roh_hash
         ON ist_buchung (roh_hash) WHERE roh_hash IS NOT NULL`,
    ],
  },
  {
    version: 47, // Die Vertragszuordnung gehört an die Buchung, nicht in eine 1:1-Tabelle
    sql: [
      // WARUM DIE TABELLE VERSCHWINDET. `vertrag_zuordnung` hielt eine N:1-Beziehung
      // (viele Buchungen, ein Vertrag) in einer Tabelle mit `istbuchung_id` als
      // Primärschlüssel — also 1:1 zur Buchung. Nach Kardinalität gehört das als Spalte
      // an die Buchung, genau wie `kategorie_id` daneben.
      //
      // Der Lebenszyklus-Grund, der bei `umsatz_roh`/`umsatz_verarbeitung` für die
      // Trennung spricht, greift hier NICHT: beides ändert sich gleich oft, und keines
      // von beiden ist ein Beleg.
      //
      // Am Bestand gemessen und der eigentliche Anlass: es stehen Zuordnungen zu
      // Buchungen da, die es nicht mehr gibt. Als Spalte derselben Zeile kann das nicht
      // mehr passieren — Löschen räumt beides zugleich.
      `ALTER TABLE ist_buchung ADD COLUMN vertrag_id TEXT REFERENCES vertrag(id)`,
      `ALTER TABLE ist_buchung ADD COLUMN vertrag_herkunft TEXT`,

      // DIE SUBTILE STELLE, und sie entscheidet über die Fachlichkeit: `vertrag_id IS
      // NULL` ist zweideutig geworden. Es kann heissen „noch nie zugeordnet" — dann darf
      // die Automatik ran — oder „gehört AUSDRÜCKLICH zu keinem Vertrag", eine
      // Handentscheidung, die ein Fehlgriff der Automatik nicht überschreiben darf.
      //
      // Die Unterscheidung trägt `vertrag_herkunft`: gesetzt heisst „es gibt eine
      // Entscheidung". In der alten Tabelle trug das die blosse EXISTENZ der Zeile.
      // Wer das übersieht, holt den korrigierten Fehlgriff beim nächsten Abgleich zurück.
      `-- @wennTabelle vertrag_zuordnung
       UPDATE ist_buchung SET
         vertrag_id = (SELECT z.vertrag_id FROM vertrag_zuordnung z WHERE z.istbuchung_id = ist_buchung.id),
         vertrag_herkunft = (SELECT z.herkunft FROM vertrag_zuordnung z WHERE z.istbuchung_id = ist_buchung.id)
       WHERE id IN (SELECT istbuchung_id FROM vertrag_zuordnung)`,

      `DROP TABLE IF EXISTS vertrag_zuordnung`,

      // Die Vertragsansicht sucht die Zahlungen eines Vertrags — bisher über
      // ix_vertrag_zuordnung_vertrag, das mit der Tabelle wegfällt.
      `CREATE INDEX IF NOT EXISTS ix_ist_buchung_vertrag
         ON ist_buchung (vertrag_id) WHERE vertrag_id IS NOT NULL`,
    ],
  },
  {
    version: 48, // Verweise ins Leere räumen — vorher, denn danach verbietet sie der Schlüssel
    sql: [
      // Am Bestand gemessen: es zeigen Buchungen auf Kategorien, die es nicht mehr gibt,
      // und dasselbe bei den Kategorievorschlägen der Importzeilen. In der Anzeige sieht
      // das aus wie „ohne Kategorie" — in einer Auswertung, die über die Kategorie
      // gruppiert, fällt die Zeile still heraus.
      //
      // Aufgeräumt wird auf NULL und nicht durch Löschen der Zeile: die Buchung ist
      // richtig, nur ihre Einordnung ist verlorengegangen. NULL ist hier die ehrliche
      // Aussage — sie steht wieder in „ohne Kategorie" und lässt sich neu einordnen.
      //
      // EIGENE VERSION, weil die Fremdschlüssel danach kommen: mit ihnen scheiterte der
      // Umbau an genau diesen Zeilen (`CLAUDE.md`: Lesen und Abräumen getrennt halten).
      `UPDATE ist_buchung SET kategorie_id = NULL
        WHERE kategorie_id IS NOT NULL AND kategorie_id NOT IN (SELECT id FROM kategorie)`,
      `UPDATE umsatz_verarbeitung SET vorschlag_kategorie_id = NULL
        WHERE vorschlag_kategorie_id IS NOT NULL
          AND vorschlag_kategorie_id NOT IN (SELECT id FROM kategorie)`,
      `UPDATE ist_buchung SET gegenkonto_id = NULL
        WHERE gegenkonto_id IS NOT NULL AND gegenkonto_id NOT IN (SELECT id FROM zahlungskonto)`,
    ],
  },
  {
    version: 49, // Fremdschlüssel für die Achse Buchung–Konto–Kategorie und die Anhängsel
    sql: [
      // WAS EIN FREMDSCHLÜSSEL HIER LEISTET. sqlx schaltet `foreign_keys` auf jeder
      // Verbindung ein — die Constraints greifen also sofort und nicht erst, wenn jemand
      // daran denkt. Bis hierher war jede Verbindung eine blosse Textspalte, und zwei
      // Sorten Widerspruch haben sich darüber angesammelt: verbuchte Umsätze ohne
      // Buchung (v44) und Zuordnungen zu gelöschten Buchungen (v47). Beide waren
      // MESSBAR, keine Theorie.
      //
      // SQLite kann Constraints nicht per ALTER TABLE nachrüsten, deshalb werden die
      // Tabellen neu gebaut: anlegen, umkopieren, tauschen. Jeder Schritt für sich
      // wiederholbar (`-- @wennTabelle`), weil Migrationen hier ohne Transaktion laufen.
      //
      // DIE LÖSCHREGELN sind fachliche Entscheidungen und keine Formsache:
      //
      //  • CASCADE, wo das Angehängte ohne sein Gegenstück gegenstandslos ist —
      //    Aufteilungen einer Buchung, Werte und Positionen eines Depots.
      //  • SET NULL, wo der Verweis wegfällt, die Zeile aber richtig bleibt: eine
      //    gelöschte Kategorie macht die Buchung nicht falsch, nur uneingeordnet.
      //  • Ohne Angabe (= RESTRICT), wo ein Löschen ein Fehler wäre: ein Konto mit
      //    Buchungen darf nicht verschwinden, sonst fehlt sein Geld im Saldo.
      `CREATE TABLE IF NOT EXISTS ist_buchung_neu (
         id               TEXT    PRIMARY KEY,
         datum            TEXT    NOT NULL,
         betrag           INTEGER NOT NULL,
         konto_id         TEXT    NOT NULL REFERENCES zahlungskonto(id),
         kategorie_id     TEXT    REFERENCES kategorie(id) ON DELETE SET NULL,
         charakter        TEXT    NOT NULL,
         quelle           TEXT    NOT NULL,
         plan_quelle_id   TEXT,
         plan_faelligkeit TEXT,
         roh_hash         TEXT,
         notiz            TEXT,
         transfer_id      TEXT,
         gegenkonto_id    TEXT    REFERENCES zahlungskonto(id) ON DELETE SET NULL,
         kategorie_herkunft TEXT  NOT NULL DEFAULT 'automatisch',
         zu_pruefen       INTEGER NOT NULL DEFAULT 0,
         vertrag_id       TEXT    REFERENCES vertrag(id) ON DELETE SET NULL,
         vertrag_herkunft TEXT
       )`,
      // `transfer_id` bekommt bewusst KEINEN Fremdschlüssel: sie ist kein Verweis auf
      // eine Zeile, sondern eine gemeinsame Marke der beiden Beine einer Umbuchung.
      // Ein Schlüssel darauf zeigte im Kreis.
      `-- @wennTabelle ist_buchung
       INSERT OR IGNORE INTO ist_buchung_neu
         SELECT id, datum, betrag, konto_id, kategorie_id, charakter, quelle,
                plan_quelle_id, plan_faelligkeit, roh_hash, notiz, transfer_id,
                gegenkonto_id, kategorie_herkunft, zu_pruefen, vertrag_id, vertrag_herkunft
         FROM ist_buchung`,
      `DROP TABLE IF EXISTS ist_buchung`,
      `-- @wennTabelle ist_buchung_neu
       ALTER TABLE ist_buchung_neu RENAME TO ist_buchung`,
      `CREATE UNIQUE INDEX IF NOT EXISTS ux_ist_planref
         ON ist_buchung (plan_quelle_id, plan_faelligkeit) WHERE plan_quelle_id IS NOT NULL`,
      `CREATE INDEX IF NOT EXISTS ix_ist_buchung_roh_hash
         ON ist_buchung (roh_hash) WHERE roh_hash IS NOT NULL`,
      `CREATE INDEX IF NOT EXISTS ix_ist_buchung_vertrag
         ON ist_buchung (vertrag_id) WHERE vertrag_id IS NOT NULL`,
      `CREATE INDEX IF NOT EXISTS ix_ist_buchung_konto ON ist_buchung (konto_id)`,

      // Eine Aufteilung ohne ihre Buchung ist Geld ohne Herkunft — CASCADE.
      `CREATE TABLE IF NOT EXISTS ist_buchung_aufteilung_neu (
         id            TEXT    PRIMARY KEY,
         istbuchung_id TEXT    NOT NULL REFERENCES ist_buchung(id) ON DELETE CASCADE,
         kategorie_id  TEXT    NOT NULL REFERENCES kategorie(id),
         betrag        INTEGER NOT NULL,
         notiz         TEXT
       )`,
      `-- @wennTabelle ist_buchung_aufteilung
       INSERT OR IGNORE INTO ist_buchung_aufteilung_neu
         SELECT id, istbuchung_id, kategorie_id, betrag, notiz FROM ist_buchung_aufteilung`,
      `DROP TABLE IF EXISTS ist_buchung_aufteilung`,
      `-- @wennTabelle ist_buchung_aufteilung_neu
       ALTER TABLE ist_buchung_aufteilung_neu RENAME TO ist_buchung_aufteilung`,
      `CREATE INDEX IF NOT EXISTS ix_aufteilung_buchung
         ON ist_buchung_aufteilung (istbuchung_id)`,

      // Anker, Depotwerte und Depotpositionen sind BEOBACHTUNGEN zu ihrem Gegenstück.
      // Fällt das Konto oder das Depot, sind sie gegenstandslos.
      `CREATE TABLE IF NOT EXISTS kontostand_anker_neu (
         konto_id   TEXT    NOT NULL REFERENCES zahlungskonto(id) ON DELETE CASCADE,
         datum      TEXT    NOT NULL,
         herkunft   TEXT    NOT NULL,
         betrag     INTEGER NOT NULL,
         erfasst_am TEXT    NOT NULL,
         PRIMARY KEY (konto_id, datum, herkunft)
       )`,
      `-- @wennTabelle kontostand_anker
       INSERT OR IGNORE INTO kontostand_anker_neu SELECT * FROM kontostand_anker`,
      `DROP TABLE IF EXISTS kontostand_anker`,
      `-- @wennTabelle kontostand_anker_neu
       ALTER TABLE kontostand_anker_neu RENAME TO kontostand_anker`,

      `CREATE TABLE IF NOT EXISTS depotwert_neu (
         depot_id   TEXT    NOT NULL REFERENCES depot(id) ON DELETE CASCADE,
         stichtag   TEXT    NOT NULL,
         gesamtwert INTEGER NOT NULL,
         erfasst_am TEXT    NOT NULL,
         PRIMARY KEY (depot_id, stichtag)
       )`,
      `-- @wennTabelle depotwert
       INSERT OR IGNORE INTO depotwert_neu SELECT * FROM depotwert`,
      `DROP TABLE IF EXISTS depotwert`,
      `-- @wennTabelle depotwert_neu
       ALTER TABLE depotwert_neu RENAME TO depotwert`,

      `CREATE TABLE IF NOT EXISTS depotposition_neu (
         depot_id       TEXT NOT NULL REFERENCES depot(id) ON DELETE CASCADE,
         stichtag       TEXT NOT NULL,
         kennung        TEXT NOT NULL,
         isin           TEXT,
         wkn            TEXT,
         name           TEXT,
         stueck         REAL,
         kurs           REAL,
         wert           INTEGER,
         waehrung       TEXT,
         einstand_datum TEXT,
         einstand_kurs  REAL,
         PRIMARY KEY (depot_id, stichtag, kennung)
       )`,
      `-- @wennTabelle depotposition
       INSERT OR IGNORE INTO depotposition_neu SELECT * FROM depotposition`,
      `DROP TABLE IF EXISTS depotposition`,
      `-- @wennTabelle depotposition_neu
       ALTER TABLE depotposition_neu RENAME TO depotposition`,

      // Eine Erkennungsregel ohne ihren Vertrag erkennt für niemanden — CASCADE.
      `CREATE TABLE IF NOT EXISTS vertrag_erkennung_neu (
         vertrag_id  TEXT    PRIMARY KEY REFERENCES vertrag(id) ON DELETE CASCADE,
         schluessel  TEXT    NOT NULL,
         betrag_von  INTEGER,
         betrag_bis  INTEGER,
         gueltig_ab  TEXT,
         gueltig_bis TEXT,
         konto_id    TEXT    REFERENCES zahlungskonto(id) ON DELETE SET NULL
       )`,
      `-- @wennTabelle vertrag_erkennung
       INSERT OR IGNORE INTO vertrag_erkennung_neu SELECT * FROM vertrag_erkennung`,
      `DROP TABLE IF EXISTS vertrag_erkennung`,
      `-- @wennTabelle vertrag_erkennung_neu
       ALTER TABLE vertrag_erkennung_neu RENAME TO vertrag_erkennung`,
    ],
  },
  {
    version: 50, // Der Rest der Verweise — Ordnen, Planen, Erkennen
    sql: [
      // Dieselbe Übung wie in v49, für die Tabellen, die auf Kategorie, Konto und Vertrag
      // zeigen. Am Bestand ist hier heute nichts verwaist — aber genau das ist der
      // Zeitpunkt, an dem ein Fremdschlüssel billig ist: er hält, ohne dass vorher etwas
      // repariert werden müsste.
      //
      // SET NULL durchgehend statt CASCADE: ein Budget, eine Zahlungsregel oder ein
      // Inventargegenstand ist nicht gegenstandslos, weil seine Kategorie verschwindet.
      // Er ist dann uneingeordnet, und das soll man sehen und geraderücken können.
      `CREATE TABLE IF NOT EXISTS kategorie_neu (
         id                TEXT PRIMARY KEY,
         name              TEXT NOT NULL,
         eltern_id         TEXT REFERENCES kategorie(id) ON DELETE SET NULL,
         default_charakter TEXT NOT NULL
       )`,
      `-- @wennTabelle kategorie
       INSERT OR IGNORE INTO kategorie_neu SELECT * FROM kategorie`,
      `DROP TABLE IF EXISTS kategorie`,
      `-- @wennTabelle kategorie_neu
       ALTER TABLE kategorie_neu RENAME TO kategorie`,

      // `kategorie_id` ist NOT NULL — eine Budgetzeile ohne Kategorie hätte keinen
      // Gegenstand. Deshalb hier CASCADE: fällt die Kategorie, fällt ihr Budget mit.
      `CREATE TABLE IF NOT EXISTS budget_neu (
         id               TEXT PRIMARY KEY,
         kategorie_id     TEXT NOT NULL REFERENCES kategorie(id) ON DELETE CASCADE,
         konto_id         TEXT REFERENCES zahlungskonto(id) ON DELETE SET NULL,
         betrag_pro_monat INTEGER,
         art              TEXT,
         start            TEXT
       )`,
      `-- @wennTabelle budget
       INSERT OR IGNORE INTO budget_neu SELECT id, kategorie_id, konto_id, betrag_pro_monat, art, start FROM budget`,
      `DROP TABLE IF EXISTS budget`,
      `-- @wennTabelle budget_neu
       ALTER TABLE budget_neu RENAME TO budget`,

      `CREATE TABLE IF NOT EXISTS zahlungsregel_neu (
         id           TEXT PRIMARY KEY,
         bezeichnung  TEXT    NOT NULL,
         betrag       INTEGER NOT NULL,
         rhythmus     TEXT    NOT NULL,
         startdatum   TEXT    NOT NULL,
         charakter    TEXT    NOT NULL,
         konto_id     TEXT REFERENCES zahlungskonto(id) ON DELETE SET NULL,
         kategorie_id TEXT REFERENCES kategorie(id) ON DELETE SET NULL,
         vertrag_id   TEXT REFERENCES vertrag(id) ON DELETE SET NULL
       )`,
      `-- @wennTabelle zahlungsregel
       INSERT OR IGNORE INTO zahlungsregel_neu
         SELECT id, bezeichnung, betrag, rhythmus, startdatum, charakter,
                konto_id, kategorie_id, vertrag_id FROM zahlungsregel`,
      `DROP TABLE IF EXISTS zahlungsregel`,
      `-- @wennTabelle zahlungsregel_neu
       ALTER TABLE zahlungsregel_neu RENAME TO zahlungsregel`,

      `CREATE TABLE IF NOT EXISTS inventargegenstand_neu (
         id                   TEXT PRIMARY KEY,
         bezeichnung          TEXT    NOT NULL,
         wiederbeschaffung    INTEGER NOT NULL,
         nutzungsdauer_monate INTEGER NOT NULL,
         anschaffung          TEXT    NOT NULL,
         kategorie_id         TEXT REFERENCES kategorie(id) ON DELETE SET NULL,
         konto_id             TEXT REFERENCES zahlungskonto(id) ON DELETE SET NULL
       )`,
      `-- @wennTabelle inventargegenstand
       INSERT OR IGNORE INTO inventargegenstand_neu
         SELECT id, bezeichnung, wiederbeschaffung, nutzungsdauer_monate, anschaffung,
                kategorie_id, konto_id FROM inventargegenstand`,
      `DROP TABLE IF EXISTS inventargegenstand`,
      `-- @wennTabelle inventargegenstand_neu
       ALTER TABLE inventargegenstand_neu RENAME TO inventargegenstand`,

      // Eine Festlegung ohne ihre Kategorie ist eine Regel, die auf nichts zeigt —
      // CASCADE. Sie neu zu setzen ist ein Klick, sie stumm ins Leere zeigen zu lassen
      // kostet eine Fehlersuche.
      `CREATE TABLE IF NOT EXISTS kategorie_festlegung_neu (
         muster       TEXT PRIMARY KEY,
         kategorie_id TEXT NOT NULL REFERENCES kategorie(id) ON DELETE CASCADE,
         angelegt_am  TEXT NOT NULL
       )`,
      `-- @wennTabelle kategorie_festlegung
       INSERT OR IGNORE INTO kategorie_festlegung_neu SELECT * FROM kategorie_festlegung`,
      `DROP TABLE IF EXISTS kategorie_festlegung`,
      `-- @wennTabelle kategorie_festlegung_neu
       ALTER TABLE kategorie_festlegung_neu RENAME TO kategorie_festlegung`,

      // Der Kategorievorschlag der Importzeile — hier war Schaden GEMESSEN (v48 hat ihn
      // aufgeräumt). SET NULL: die Zeile bleibt, nur der Vorschlag ist hinfällig.
      `CREATE TABLE IF NOT EXISTS umsatz_verarbeitung_neu (
         umsatz_id              TEXT PRIMARY KEY REFERENCES umsatz_roh(id) ON DELETE CASCADE,
         zahlungskonto_id       TEXT NOT NULL REFERENCES zahlungskonto(id),
         status                 TEXT NOT NULL,
         istbuchung_id          TEXT REFERENCES ist_buchung(id) ON DELETE SET NULL,
         vorschlag_kategorie_id TEXT REFERENCES kategorie(id) ON DELETE SET NULL,
         vorschlag_charakter    TEXT,
         vorschlag_quelle       TEXT,
         geaendert_am           TEXT NOT NULL
       )`,
      `-- @wennTabelle umsatz_verarbeitung
       INSERT OR IGNORE INTO umsatz_verarbeitung_neu SELECT * FROM umsatz_verarbeitung`,
      `DROP TABLE IF EXISTS umsatz_verarbeitung`,
      `-- @wennTabelle umsatz_verarbeitung_neu
       ALTER TABLE umsatz_verarbeitung_neu RENAME TO umsatz_verarbeitung`,
      `CREATE INDEX IF NOT EXISTS ix_umsatz_verarbeitung_status ON umsatz_verarbeitung (status)`,
      `CREATE INDEX IF NOT EXISTS ix_umsatz_verarbeitung_buchung ON umsatz_verarbeitung (istbuchung_id) WHERE istbuchung_id IS NOT NULL`,
      `CREATE INDEX IF NOT EXISTS ix_umsatz_verarbeitung_konto ON umsatz_verarbeitung (zahlungskonto_id)`,
    ],
  },
  {
    version: 51, // Die letzten sieben Verweise — Vertrag, Lauf, Bankzuordnung, Depot
    sql: [
      // Diese sieben hatte ich beim Durchgehen übersehen; gefunden hat sie der Test, der
      // JEDE Verweisspalte gegen die Fremdschlüsselliste hält. Das ist der Grund, warum
      // so ein Test mehr wert ist als eine sorgfältige Liste: die Liste war sorgfältig
      // und trotzdem unvollständig.
      `CREATE TABLE IF NOT EXISTS vertrag_neu (
         id                      TEXT PRIMARY KEY,
         anbieter                TEXT NOT NULL,
         vertragsnummer          TEXT,
         inhaber_id              TEXT REFERENCES person(id) ON DELETE SET NULL,
         beginn                  TEXT NOT NULL,
         mindestlaufzeit_monate  INTEGER,
         verlaengerung           TEXT NOT NULL,
         verlaengerung_monate    INTEGER,
         kuendigungsfrist_monate INTEGER,
         status                  TEXT NOT NULL,
         notizen                 TEXT,
         kategorie_id            TEXT REFERENCES kategorie(id) ON DELETE SET NULL,
         art                     TEXT NOT NULL DEFAULT 'abo'
       )`,
      `-- @wennTabelle vertrag
       INSERT OR IGNORE INTO vertrag_neu
         SELECT id, anbieter, vertragsnummer, inhaber_id, beginn, mindestlaufzeit_monate,
                verlaengerung, verlaengerung_monate, kuendigungsfrist_monate, status,
                notizen, kategorie_id, art FROM vertrag`,
      `DROP TABLE IF EXISTS vertrag`,
      `-- @wennTabelle vertrag_neu
       ALTER TABLE vertrag_neu RENAME TO vertrag`,

      // Der LAUF ist ein Protokoll: was einmal abgerufen wurde, bleibt wahr, auch wenn
      // Zugang oder Konto später verschwinden. Deshalb SET NULL und nicht CASCADE — die
      // Herkunft einer Zeile darf nicht rückwirkend gelöscht werden.
      `CREATE TABLE IF NOT EXISTS import_lauf_neu (
         id               TEXT PRIMARY KEY,
         quelle           TEXT    NOT NULL,
         zeitpunkt        TEXT    NOT NULL,
         dateiname        TEXT,
         eingelesen       INTEGER NOT NULL DEFAULT 0,
         neu              INTEGER NOT NULL DEFAULT 0,
         duplikate        INTEGER NOT NULL DEFAULT 0,
         zugang_id        TEXT REFERENCES bankzugang(id) ON DELETE SET NULL,
         zahlungskonto_id TEXT REFERENCES zahlungskonto(id) ON DELETE SET NULL,
         format           TEXT,
         abgeschnitten    INTEGER NOT NULL DEFAULT 0
       )`,
      `-- @wennTabelle import_lauf
       INSERT OR IGNORE INTO import_lauf_neu
         SELECT id, quelle, zeitpunkt, dateiname, eingelesen, neu, duplikate,
                zugang_id, zahlungskonto_id, format, abgeschnitten FROM import_lauf`,
      `DROP TABLE IF EXISTS import_lauf`,
      `-- @wennTabelle import_lauf_neu
       ALTER TABLE import_lauf_neu RENAME TO import_lauf`,

      // Die Zuordnung eines Bankkontos ist ohne ihren Zugang gegenstandslos — CASCADE.
      // Beim Zahlungskonto dagegen RESTRICT: solange eine Zuordnung darauf zeigt, ist das
      // Konto online geführt, und ein Löschen wäre ein Versehen.
      `CREATE TABLE IF NOT EXISTS bankkonto_zuordnung_neu (
         zugang_id         TEXT NOT NULL REFERENCES bankzugang(id) ON DELETE CASCADE,
         schluessel        TEXT NOT NULL,
         zahlungskonto_id  TEXT NOT NULL REFERENCES zahlungskonto(id),
         letzter_abruf_bis TEXT,
         letztes_format    TEXT,
         format_wahl       TEXT,
         PRIMARY KEY (zugang_id, schluessel)
       )`,
      `-- @wennTabelle bankkonto_zuordnung
       INSERT OR IGNORE INTO bankkonto_zuordnung_neu
         SELECT zugang_id, schluessel, zahlungskonto_id, letzter_abruf_bis,
                letztes_format, format_wahl FROM bankkonto_zuordnung`,
      `DROP TABLE IF EXISTS bankkonto_zuordnung`,
      `-- @wennTabelle bankkonto_zuordnung_neu
       ALTER TABLE bankkonto_zuordnung_neu RENAME TO bankkonto_zuordnung`,

      // Ein Depot ist die Sicht der Bank auf ein Wertpapierkonto; ohne den Zugang, über
      // den es abgerufen wird, gibt es nichts mehr nachzuführen. Die Werte und Positionen
      // hängen ihrerseits am Depot (v49) und gehen die Kette mit.
      `CREATE TABLE IF NOT EXISTS depot_neu (
         id          TEXT PRIMARY KEY,
         zugang_id   TEXT NOT NULL REFERENCES bankzugang(id) ON DELETE CASCADE,
         schluessel  TEXT NOT NULL,
         bezeichnung TEXT NOT NULL,
         waehrung    TEXT,
         UNIQUE (zugang_id, schluessel)
       )`,
      `-- @wennTabelle depot
       INSERT OR IGNORE INTO depot_neu SELECT id, zugang_id, schluessel, bezeichnung, waehrung FROM depot`,
      `DROP TABLE IF EXISTS depot`,
      `-- @wennTabelle depot_neu
       ALTER TABLE depot_neu RENAME TO depot`,
    ],
  },
  {
    version: 52, // Das Format gehört an den Lauf, nicht zusätzlich an jede Zeile
    sql: [
      // Die Spalte kam in v44 mit — mit dem Gedanken, den Wert eines
      // formatabhängigen Feldes (`umsatzart`, `buchungsschluessel`) an der Zeile selbst
      // deuten zu können. Sie ist überflüssig: eine Zeile gehört zu genau EINEM Lauf,
      // und der Lauf trägt das Format seit v42. Sie stünde also zweimal da und könnte
      // auseinanderlaufen.
      //
      // Wer wissen will, aus welchem Vokabular ein Wert stammt, joint über `lauf_id` —
      // dieselbe Antwort wie bei der Frage nach einer zweiten Referenz von der Buchung
      // zum Beleg (v46): der Weg ist schon da, ein zweiter macht ihn nicht kürzer,
      // sondern unzuverlässiger.
      `ALTER TABLE umsatz_roh DROP COLUMN format`,
    ],
  },
  {
    version: 53, // Was mit einer Buchung geschah — nicht nur, was zuletzt an ihr steht
    sql: [
      // Der BELEG ist seit v44 geschützt: `umsatz_roh` wird nach dem Anlegen nicht mehr
      // geschrieben. Die BUCHUNG war es nie. Jede Änderung überschrieb still, jedes
      // Löschen löschte wirklich, und was vorher dastand, war danach nicht mehr
      // feststellbar — auch nicht für den, der es selbst geändert hat.
      //
      // KEIN FREMDSCHLÜSSEL auf `ist_buchung`, und das ist der Kern der Sache: das
      // Journal muss die Löschung ÜBERLEBEN. Ein Schlüssel mit CASCADE räumte genau den
      // Eintrag weg, für den es die Tabelle gibt; einer mit RESTRICT verböte das Löschen
      // ganz. Die Spalte ist deshalb ein blosser Verweis, und der Wächter-Test führt sie
      // namentlich als Ausnahme.
      //
      // `vorher` und `nachher` halten den GANZEN Zustand als JSON, nicht die Unterschiede.
      // Ein Eintrag soll für sich lesbar sein: wer eine Kette von Diffs zurückrechnen
      // muss, um den Stand von damals zu sehen, hat kein Protokoll, sondern eine Aufgabe.
      `CREATE TABLE IF NOT EXISTS buchung_journal (
         id            TEXT PRIMARY KEY,
         istbuchung_id TEXT NOT NULL,
         zeitpunkt     TEXT NOT NULL,
         art           TEXT NOT NULL,
         vorher        TEXT,
         nachher       TEXT
       )`,
      `CREATE INDEX IF NOT EXISTS ix_journal_buchung ON buchung_journal (istbuchung_id)`,
      `CREATE INDEX IF NOT EXISTS ix_journal_zeit ON buchung_journal (zeitpunkt)`,
    ],
  },
  {
    version: 54, // Zwei Einordnungen, die die Bank schon vorgenommen hat
    sql: [
      // Beide liefert nur CAMT, und beide standen bisher im Beleg nicht, obwohl die Bank
      // sie mitschickt — die Bibliothek hat sie verworfen (im Fork nachgerüstet).
      //
      // `zweck_code` ist der SEPA-Verwendungszweckcode: SALA für Gehalt, RENT für Miete,
      // LOAN für Kredit. Anders als `umsatzart` ist das kein Vokabular, das je Institut
      // anders aussieht, sondern eine feste Liste aus dem Standard — das einzige Merkmal
      // dieser Art, das ohne Umdeutung brauchbar ist.
      `ALTER TABLE umsatz_roh ADD COLUMN zweck_code TEXT`,

      // `endempfaenger` ist der, der die Zahlung WIRKLICH bekommt, wenn ein
      // Zahlungsdienstleister dazwischensteht. Ohne ihn steht in `gegenpartei` der
      // Dienstleister — und der ist bei jedem Händler derselbe, was die
      // Kategorie-Erkennung genau dort blind macht, wo sie am meisten zu tun hätte.
      `ALTER TABLE umsatz_roh ADD COLUMN endempfaenger TEXT`,

      // Der Zweckcode ist ein Merkmal, nach dem die Erkennung filtert; die Liste ist
      // kurz, der Index deshalb klein und trennscharf.
      `CREATE INDEX IF NOT EXISTS ix_umsatz_roh_zweck ON umsatz_roh (zweck_code) WHERE zweck_code IS NOT NULL`,
    ],
  },
  {
    version: 55, // Ein Zugang weiss, ÜBER WELCHEN WEG er seine Bank erreicht
    sql: [
      // Bis hierher war jeder Bankzugang ein FinTS-Zugang — das stand nirgends, es war
      // schlicht der einzige Weg. Sobald es einen zweiten gibt, muss die Wahl irgendwo
      // stehen, und sie gehört an den ZUGANG: dasselbe Institut könnte morgen FinTS
      // anbieten, und dann wechselt der Weg, ohne dass sich sonst etwas ändert.
      //
      // Der Standard trägt den Bestand: alles Vorhandene IST FinTS, ohne Datenwanderung.
      `ALTER TABLE bankzugang ADD COLUMN art TEXT NOT NULL DEFAULT 'fints'`,
      //
      // Der Ausweis, mit dem sich die ANWENDUNG gegenüber der Bank ausweist — nicht der
      // Nutzer. Er wird gespeichert, und das ist der Unterschied zur PIN, die es
      // ausdrücklich nicht wird: die PIN ist das Geheimnis des Nutzers und lebt nur in
      // der Sitzung. Dieser Ausweis gehört zur Anwendung, ist bei jedem Aufruf nötig und
      // ändert sich nicht — ihn jedes Mal erneut zu erfragen hiesse, den Nutzer etwas
      // abtippen zu lassen, das er selbst erst aus seiner eigenen Anmeldung herauslesen
      // musste.
      //
      // FinTS-Zugänge lassen die Spalte leer; deshalb NULL erlaubt und kein Standardwert.
      `ALTER TABLE bankzugang ADD COLUMN token TEXT`,
    ],
  },
  {
    version: 56, // Abrufe von VOR v42 wussten nicht, aus welchem Zugang sie kamen
    sql: [
      // `import_lauf.zugang_id` kam erst mit v42. Alle Abrufe davor haben sie leer — und
      // seit die Bankzugänge ihre Importe je Zugang zeigen, fallen sie damit aus der
      // Liste. Die Ansicht ist dann leer, obwohl abgerufen wurde: die schlechteste Art zu
      // irren, weil sie aussieht wie eine Auskunft.
      //
      // WEG 1, der belastbare: über die Zeilen des Laufs. Ein Abruf gilt genau einem
      // Konto, und `bankkonto_zuordnung` sagt, zu welchem Zugang das Konto gehört. Am
      // Bestand geprüft: kein Lauf berührt mehr als ein Konto, die Zuordnung ist also
      // eindeutig. Das `HAVING COUNT(DISTINCT …) = 1` hält sie es auch, wenn doch einmal
      // einer auftaucht — dann bleibt er lieber leer als falsch zugeordnet.
      `UPDATE import_lauf SET zahlungskonto_id = (
         SELECT v.zahlungskonto_id FROM umsatz_roh r
         JOIN umsatz_verarbeitung v ON v.umsatz_id = r.id
         WHERE r.lauf_id = import_lauf.id
         GROUP BY r.lauf_id HAVING COUNT(DISTINCT v.zahlungskonto_id) = 1)
       WHERE quelle = 'fints' AND zahlungskonto_id IS NULL`,

      `UPDATE import_lauf SET zugang_id = (
         SELECT z.zugang_id FROM bankkonto_zuordnung z
         WHERE z.zahlungskonto_id = import_lauf.zahlungskonto_id
         GROUP BY z.zahlungskonto_id HAVING COUNT(DISTINCT z.zugang_id) = 1)
       WHERE quelle = 'fints' AND zugang_id IS NULL AND zahlungskonto_id IS NOT NULL`,

      // WEG 2, für die Läufe OHNE Zeilen — und die sind der Regelfall, nicht die Ausnahme:
      // der Rückgriff holt bei jedem Abruf einige Tage doppelt, und die Mehrzahl aller
      // Abrufe bringt deshalb nichts Neues. Über die Zeilen ist da nichts abzuleiten.
      //
      // Der Dateiname trug den Zugangsnamen als Präfix („<Bank> · <Konto> · <von> bis
      // <bis>"). Das ist Fliesstext und genau der Grund, warum v42 die Spalte eingeführt
      // hat — für EINMALIGES Nachtragen taugt er trotzdem. Ein Zugang, der seither
      // umbenannt wurde, fällt durch; er bliebe dann leer, was er vorher auch war.
      // Die Eindeutigkeit steht im WHERE und nicht als HAVING in der Unterabfrage: SQLite
      // lässt die äussere Spalte dort nicht gruppieren. Passen zwei Zugänge auf denselben
      // Dateinamen, bleibt der Lauf leer — lieber gar nicht zugeordnet als falsch.
      `UPDATE import_lauf SET zugang_id = (
         SELECT b.id FROM bankzugang b
         WHERE import_lauf.dateiname LIKE b.bezeichnung || ' %')
       WHERE quelle = 'fints' AND zugang_id IS NULL AND dateiname IS NOT NULL
         AND (SELECT COUNT(*) FROM bankzugang b2
              WHERE import_lauf.dateiname LIKE b2.bezeichnung || ' %') = 1`,
    ],
  },
  {
    version: 57, // Buchungen, die ihrem eigenen Beleg widersprechen
    sql: [
      // WIE DAS ENTSTEHEN KONNTE. Beim Bearbeiten wurde das Vorzeichen aus dem CHARAKTER
      // neu gebildet. Wer eine Erstattung in die Kategorie legte, in der die Ausgabe
      // stattgefunden hatte — dort gehört sie hin, damit sie das Budget entlastet —, bekam
      // deren Vorgabe „Aufwand" und damit aus einem Zufluss einen Abfluss.
      //
      // Das Betragsfeld ist bei Online-Konten gesperrt. Es hat also niemand etwas
      // eingegeben, das sich hätte ändern dürfen; die Buchung drehte sich beim Speichern
      // der Kategorie um. Behoben ist das in `buchungBearbeiten` — dort kommt die Richtung
      // jetzt vom Beleg. Die Buchungen, die es schon erwischt hat, kommen hier zurecht.
      //
      // Erst das JOURNAL, dann die Änderung: sonst hielte es einen Zustand fest, den es
      // zum Zeitpunkt des Eintrags schon nicht mehr gibt. Eine Korrektur, die sich selbst
      // nicht protokolliert, ist genau die Sorte stille Änderung, gegen die es das
      // Journal gibt — auch wenn sie diesmal von uns kommt.
      `INSERT INTO buchung_journal (id, istbuchung_id, zeitpunkt, art, vorher, nachher)
       SELECT lower(hex(randomblob(16))), b.id, strftime('%Y-%m-%dT%H:%M:%fZ','now'),
              'geaendert',
              json_object('betrag', b.betrag, 'hinweis', 'Richtung widersprach dem Beleg'),
              json_object('betrag', -b.betrag, 'hinweis', 'Richtung aus dem Beleg wiederhergestellt')
       FROM ist_buchung b
       JOIN umsatz_verarbeitung v ON v.istbuchung_id = b.id
       JOIN umsatz_roh r ON r.id = v.umsatz_id
       WHERE b.betrag <> 0 AND r.betrag <> 0 AND ((b.betrag < 0) <> (r.betrag < 0))`,

      `UPDATE ist_buchung SET betrag = -betrag
       WHERE id IN (
         SELECT b.id FROM ist_buchung b
         JOIN umsatz_verarbeitung v ON v.istbuchung_id = b.id
         JOIN umsatz_roh r ON r.id = v.umsatz_id
         WHERE b.betrag <> 0 AND r.betrag <> 0 AND ((b.betrag < 0) <> (r.betrag < 0)))`,
    ],
  },

  {
    version: 58, // Ein Budget hat nicht EINEN Betrag, sondern eine Reihe davon
    sql: [
      // Der Rahmen eines Budgets ändert sich — und bis hierher überschrieb eine Änderung
      // die Vergangenheit: wer im August von 400 auf 450 ging, sah rückwirkend jeden Monat
      // mit 450 geplant. Damit ist nicht mehr feststellbar, wogegen man damals gemessen
      // hat, und ein aufbauendes Budget rechnete seinen ganzen Sockel neu.
      //
      // `ab_monat` und nicht `ab_datum`: ein Budget ist eine Monatsgrösse. Ein Wechsel
      // mitten im Monat müsste anteilig gerechnet werden, und dafür gibt es keinen
      // fachlichen Grund — geändert wird zum Ersten.
      //
      // CASCADE wie beim Budget selbst: eine Betragszeile ohne ihr Budget hätte keinen
      // Gegenstand.
      `CREATE TABLE IF NOT EXISTS budget_betrag (
         budget_id TEXT    NOT NULL REFERENCES budget(id) ON DELETE CASCADE,
         ab_monat  TEXT    NOT NULL,
         betrag    INTEGER NOT NULL,
         PRIMARY KEY (budget_id, ab_monat)
       )`,

      // Der bisherige Betrag wird die ERSTE Version, gültig ab dem Startmonat des
      // Budgets. Rückwirkend etwas anderes anzunehmen wäre erfunden: mehr als „so war es
      // zuletzt geplant" wissen wir über die Vergangenheit nicht.
      //
      // `INSERT OR IGNORE` über den Primärschlüssel macht das Statement wiederholbar —
      // ein zweiter Lauf schreibt nichts, und schon von Hand geänderte Zeilen bleiben.
      // `@wennSpalte`, weil v59 die Spalte gleich danach fallen lässt: läuft diese
      // Version noch einmal, gäbe es sie nicht mehr, und SQLite prüft Spaltennamen beim
      // Parsen — ein `WHERE … IS NOT NULL` rettete daran nichts.
      `-- @wennSpalte budget.betrag_pro_monat
       INSERT OR IGNORE INTO budget_betrag (budget_id, ab_monat, betrag)
         SELECT id, substr(start, 1, 7), betrag_pro_monat
         FROM budget WHERE betrag_pro_monat IS NOT NULL`,
    ],
  },

  {
    version: 59, // Der alte Einzelbetrag ist weg — er lag jetzt zweimal da
    sql: [
      // Eigene Version, weil v58 die Spalte LIEST. Stünde beides zusammen und der Lauf
      // bräche dazwischen ab, liefe v58 beim nächsten Start gegen die fehlende Spalte —
      // SQLite prüft Spaltennamen beim Parsen, ein `WHERE` rettet daran nichts.
      //
      // Wegnehmen dürfen wir im Alpha (CLAUDE.md); zwei Orte für denselben Betrag wären
      // sonst genau die Altlast, aus der beim nächsten Anfassen zwei Wahrheiten werden.
      `ALTER TABLE budget DROP COLUMN betrag_pro_monat`,
    ],
  },

  {
    version: 60, // „Einnahmen > Erstattungen" widerspricht der Regel und faellt weg
    sql: [
      // ENTSCHIEDEN: ein Rueckfluss gehoert in die Kategorie der AUSGABE, nicht unter die
      // Einnahmen. Eine Erstattung fuer Kleidung entlastet das Kleidungsbudget; als
      // Ertrag gebucht blaeht sie die Einnahmen auf und entlastet nichts. Beide Wege
      // standen bis hier offen, und die Kategorie-Erkennung nahm liebend gern den
      // falschen — das Wort steht oft genug im Verwendungszweck.
      //
      // Der Charakter bleibt, was er ist: er sagt WOFUER das Geld war. Das Vorzeichen
      // sagt, wohin es floss. Eine Erstattung ist damit ein Aufwand mit positivem Betrag
      // (siehe CLAUDE.md), und dafuer braucht es keine eigene Kategorie.
      //
      // Geloescht wird nur, wenn die Kategorie WIRKLICH leer ist — geprueft gegen jede
      // Spalte, die auf eine Kategorie zeigt, und gegen eigene Kinder. Hat jemand sie
      // benutzt, bleibt sie stehen: dann ist es sein Bestand, und was damit geschieht,
      // ist eine Entscheidung und keine Migration. Zweiter Lauf: nichts mehr da, nichts
      // passiert — wiederholbar ohne Marker.
      //
      // `klassifikator_modell.kategorien` bleibt bewusst aussen vor. Das Modell ist
      // abgeleitet und wird neu trainiert; ein trainierter Name waere ein Grund, ein
      // Modell zu erneuern, aber keiner, eine leere Kategorie zu behalten.
      `DELETE FROM kategorie
         WHERE name = 'Erstattungen'
           AND eltern_id IN (SELECT id FROM kategorie WHERE name = 'Einnahmen' AND eltern_id IS NULL)
           AND NOT EXISTS (SELECT 1 FROM kategorie x            WHERE x.eltern_id             = kategorie.id)
           AND NOT EXISTS (SELECT 1 FROM ist_buchung x          WHERE x.kategorie_id          = kategorie.id)
           AND NOT EXISTS (SELECT 1 FROM ist_buchung_aufteilung x WHERE x.kategorie_id        = kategorie.id)
           AND NOT EXISTS (SELECT 1 FROM budget x               WHERE x.kategorie_id          = kategorie.id)
           AND NOT EXISTS (SELECT 1 FROM zahlungsregel x        WHERE x.kategorie_id          = kategorie.id)
           AND NOT EXISTS (SELECT 1 FROM inventargegenstand x   WHERE x.kategorie_id          = kategorie.id)
           AND NOT EXISTS (SELECT 1 FROM kategorie_festlegung x WHERE x.kategorie_id          = kategorie.id)
           AND NOT EXISTS (SELECT 1 FROM vertrag x              WHERE x.kategorie_id          = kategorie.id)
           AND NOT EXISTS (SELECT 1 FROM umsatz_verarbeitung x  WHERE x.vorschlag_kategorie_id = kategorie.id)`,
    ],
  },
  {
    version: 61, // Frei benannte Kontogruppen
    sql: [
      // Eine Gruppe ist eine SICHT, keine Rechenregel — sie steht deshalb NEBEN der
      // Kontoklasse und ersetzt sie nicht: die Klasse entscheidet, ob ein Saldo zu den
      // liquiden Mitteln zaehlt (genau eine je Konto), eine Gruppe buendelt nur, was man
      // zusammen ansehen will (beliebig viele je Konto).
      `CREATE TABLE IF NOT EXISTS kontogruppe (
         id TEXT PRIMARY KEY,
         bezeichnung TEXT NOT NULL
       )`,
      // Eigene Tabelle statt einer JSON-Spalte wie bei `zahlungskonto.inhaber_ids`, und
      // der Grund ist der Fremdschluessel: ein geloeschtes Konto raeumt seine
      // Mitgliedschaften mit ab. In einer JSON-Liste bliebe seine Id stehen, und ein
      // verwaister Verweis in einem Textfeld faellt niemandem auf — bis eine Gruppe
      // Konten zaehlt, die es nicht mehr gibt.
      `CREATE TABLE IF NOT EXISTS kontogruppe_konto (
         gruppe_id TEXT NOT NULL REFERENCES kontogruppe(id) ON DELETE CASCADE,
         konto_id  TEXT NOT NULL REFERENCES zahlungskonto(id) ON DELETE CASCADE,
         PRIMARY KEY (gruppe_id, konto_id)
       )`,
      `CREATE INDEX IF NOT EXISTS idx_kontogruppe_konto ON kontogruppe_konto(konto_id)`,
    ],
  },
  {
    version: 62, // Der Plan-Bezug an der Ist-Buchung faellt — es gab ihn nie
    sql: [
      // `plan_quelle_id`/`plan_faelligkeit` sollten eine Buchung tragen, die einen
      // Plan-Posten per Haekchen bestaetigt. Das Haekchen wurde nie gebaut: kein
      // Use-Case hat die Spalten je beschrieben, und im Bestand ist keine einzige Zeile
      // gesetzt (geprueft vor dem Abraeumen, wie das Alpha-Stadium es verlangt).
      //
      // Was bleibt, ist der Typ `PlanRef` im Kern — er identifiziert weiterhin eine
      // PROJIZIERTE Zeile im Kontoregister. Nur die Ist-Seite faellt.
      //
      // Der Index zuerst: er steht auf beiden Spalten, und SQLite laesst eine Spalte
      // nicht fallen, solange ein Index sie braucht.
      `DROP INDEX IF EXISTS ux_ist_planref`,
      `ALTER TABLE ist_buchung DROP COLUMN plan_quelle_id`,
      `ALTER TABLE ist_buchung DROP COLUMN plan_faelligkeit`,
    ],
  },
  {
    version: 63, // Halbe Umbuchungen sind keine — sie bekommen ihre Richtung zurueck
    sql: [
      // Eine Umbuchung ohne Gegenbuchung gibt es nicht: liegt das Gegenkonto nicht im
      // Bestand, hat das Geld den erfassten Bereich verlassen. Der Import erzeugte solche
      // Zeilen bis 2026-08-29 als einseitige Umschichtung, und die zaehlte in kein Budget
      // und in keine Ausgabe — das Geld war weg und fehlte nirgends.
      //
      // Sie werden NICHT geloescht: die Zahlung hat stattgefunden, ihr Betrag steht im
      // Saldo. Was faellt, ist nur die Behauptung, sie sei eine Verschiebung gewesen.
      //
      // Die Kategorie bleibt leer — welche Ausgabe es war, weiss nur der Mensch. Die
      // Zeilen sind danach ueber den Kategorie-Abgleich oder von Hand zu fuellen.
      //
      // Vier Bedingungen, und jede haelt einen Fall heraus, der bleiben muss:
      //   transfer_id IS NULL      — ein echtes Paar bleibt ein Paar
      //   kategorie_id IS NULL     — "Sparen & Anlegen" ist eine gewollte Umschichtung
      //   keine Aufteilung         — dort stehen die Kategorien in einer eigenen Tabelle,
      //                              kategorie_id ist dann leer OHNE unkategorisiert zu sein
      //   betrag <> 0              — waere keine Buchung; kann per Invariante nicht sein
      //
      // Wiederholbar: nach dem ersten Lauf trifft WHERE nichts mehr.
      `UPDATE ist_buchung
          SET charakter = CASE WHEN betrag < 0 THEN 'Aufwand' ELSE 'Ertrag' END
        WHERE charakter = 'Umschichtung'
          AND transfer_id IS NULL
          AND kategorie_id IS NULL
          AND betrag <> 0
          AND NOT EXISTS (
                SELECT 1 FROM ist_buchung_aufteilung a WHERE a.istbuchung_id = ist_buchung.id
              )`,
    ],
  },
  {
    version: 64, // Die Kategorie-Festlegung faellt weg
    sql: [
      // „Immer bei diesem Empfaenger" war eine eigene Ebene ueber der Erkennung, direkt
      // vor dem Vertrag. Sie war kein Schutz — eine Handkorrektur ist ueber
      // `kategorie_herkunft` ohnehin sicher —, sondern eine VERALLGEMEINERUNG: sie trug
      // eine Korrektur auf andere und kuenftige Zahlungen desselben Empfaengers.
      //
      // Genau das soll das Modell leisten, und zwar ueber alle Merkmale statt ueber den
      // Empfaenger allein. Mit einem mitgelieferten Modell gibt es keinen Grund mehr,
      // daneben eine zweite, schwaechere Verallgemeinerung zu pflegen.
      //
      // Hier wird ausnahmsweise NICHT geprueft, ob das Ziel leer ist: die Tabelle traegt
      // Bedienentscheidungen, keine Zahlungen. Was verlorengeht, ist die Zuordnung selbst
      // — und die steht an jeder betroffenen Buchung weiterhin in `kategorie_id`, dort
      // von der Festlegung hineingeschrieben. Kein Betrag und kein Beleg haengt daran.
      `DROP TABLE IF EXISTS kategorie_festlegung`,
    ],
  },
  {
    version: 65, // Aus dem Inventar werden Ruecklagen
    sql: [
      // Der Gegenstand war zu eng. Man legt auch fuer einen Urlaub zurueck, und der hat
      // keinen Wiederbeschaffungswert und keine Nutzungsdauer. Deshalb sind ZIEL und
      // FRIST jetzt optional, und daneben steht eine freie RATE. Genau eine der beiden
      // Formen ist ausgefuellt; die Anwendungsschicht setzt das durch.
      //
      // Die Unterscheidung traegt mehr als die Anzeige: an ihr haengt, was nach dem
      // Ausbuchen passiert — mit Ziel faengt die Ruecklage von vorn an, ohne Ziel ist
      // sie erledigt. Ein eigenes Feld „wiederkehrend" waere daneben eine zweite
      // Wahrheit, die der ersten widersprechen kann.
      `CREATE TABLE IF NOT EXISTS ruecklage (
         id           TEXT PRIMARY KEY,
         bezeichnung  TEXT NOT NULL,
         ziel         INTEGER,
         frist_monate INTEGER,
         rate         INTEGER,
         beginn       TEXT NOT NULL,
         kategorie_id TEXT REFERENCES kategorie(id) ON DELETE SET NULL,
         konto_id     TEXT REFERENCES zahlungskonto(id) ON DELETE SET NULL
       )`,
      // Jeder bisherige Gegenstand hatte Ziel und Frist — er wandert unveraendert
      // herueber und verhaelt sich danach genauso wie vorher.
      `-- @wennTabelle inventargegenstand
       INSERT OR IGNORE INTO ruecklage (id, bezeichnung, ziel, frist_monate, rate, beginn, kategorie_id, konto_id)
         SELECT id, bezeichnung, wiederbeschaffung, nutzungsdauer_monate, NULL,
                anschaffung, kategorie_id, konto_id FROM inventargegenstand`,
      `DROP TABLE IF EXISTS inventargegenstand`,

      // Das Ausbuchen ist eine AUFZEICHNUNG und kein Zustand: der Zustand steht an der
      // Ruecklage (`beginn`) beziehungsweise darin, dass es sie nicht mehr gibt.
      //
      // Auf `ist_buchung` steht deshalb bewusst SET NULL und nicht CASCADE: welche
      // Buchung es war, soll auch dann noch dastehen, wenn die Buchung geloescht wird —
      // dieselbe Ueberlegung wie beim `buchung_journal`, nur eine Nummer kleiner.
      `CREATE TABLE IF NOT EXISTS ruecklage_ausbuchung (
         id            TEXT PRIMARY KEY,
         ruecklage_id  TEXT NOT NULL REFERENCES ruecklage(id) ON DELETE CASCADE,
         datum         TEXT NOT NULL,
         betrag        INTEGER NOT NULL,
         istbuchung_id TEXT REFERENCES ist_buchung(id) ON DELETE SET NULL,
         notiz         TEXT
       )`,
      `CREATE INDEX IF NOT EXISTS ix_ruecklage_ausbuchung
         ON ruecklage_ausbuchung(ruecklage_id, datum)`,

      // Die Ausnahme von der Budgetbewertung. Eine Neuanschaffung, fuer die jahrelang
      // zurueckgelegt wurde, ist keine Ausgabe, an der sich ein Monatsbudget messen
      // lassen muesste — sie wuerde jedes sprengen.
      //
      // POSITIV benannt und mit Vorgabe 1: eine Buchung ist budgetrelevant, solange
      // niemand etwas anderes sagt. Ein `nicht_budgetrelevant` waere beim Lesen eine
      // doppelte Verneinung, und die faellt in einem `WHERE` irgendwann falsch aus.
      `ALTER TABLE ist_buchung ADD COLUMN budgetrelevant INTEGER NOT NULL DEFAULT 1`,
    ],
  },
  {
    version: 66, // Umbuchungsvertraege: eine Zahlungsregel bekommt ein Zielkonto
    sql: [
      // Mit Gegenkonto beschreibt die Regel keine Zahlung nach draussen mehr, sondern
      // eine Verschiebung zwischen zwei eigenen Konten. Sinnvoll nur zusammen mit
      // `charakter = 'Umschichtung'`; erzwungen wird das an der Anwendungsgrenze, weil
      // SQLite eine Bedingung ueber zwei Spalten nur mit einem CHECK ausdruecken kann
      // und ein CHECK an einer bestehenden Tabelle einen Umbau kostet.
      //
      // Es steht an der REGEL und nicht am Vertrag: die Regel beschreibt die Zahlung,
      // der Vertrag die Vereinbarung darueber. Derselbe Grund, aus dem `konto_id` dort
      // steht.
      `ALTER TABLE zahlungsregel ADD COLUMN gegenkonto_id TEXT REFERENCES zahlungskonto(id) ON DELETE SET NULL`,
    ],
  },
  {
    version: 67, // Vier CAMT-Angaben, die bislang beim Abruf auf den Boden fielen
    sql: [
      // Alle vier stehen im CAMT-Dokument und wurden bis zum Bibliotheks-Stand b0d0e4e
      // gar nicht ausgelesen. Sie kommen jetzt mit, obwohl heute NICHTS sie auswertet —
      // und das ist der Punkt: ein Institut haelt Umsaetze nur eine begrenzte Zeit vor.
      // Was heute nicht abgeholt wird, ist fuer die Vergangenheit nicht nachzuholen,
      // waehrend eine Spalte, die dasteht und wartet, nichts kostet. Dieselbe
      // Ueberlegung wie bei der Jahresstufe der Sicherungen.
      //
      // Jede bekommt eine EIGENE Spalte statt in eine passende bestehende zu wandern.
      // Der naheliegende Griff waere `bank_buchungscode` in `buchungsschluessel` — dort
      // stehen schon zwei Vokabulare (MT940 numerisch, CAMT alphabetisch), ein drittes
      // machte die Spalte endgueltig undeutbar.

      // `BkTxCd.Prtry.Cd` — der Code, den die Bank selbst vergibt. Deutsche Institute
      // setzen dort SWIFT-Typ und Geschaeftsvorfallcode zusammen. Damit ist es das
      // CAMT-Gegenstueck zum numerischen Schluessel aus MT940 `:61:`, und der Weg zu
      // einer Abbildung zwischen beiden Vokabularen, die bisher nur zu raten waere.
      `ALTER TABLE umsatz_roh ADD COLUMN bank_buchungscode TEXT`,

      // `NtryRef` — die Referenz, die die Bank dem EINTRAG gibt. Steht neben
      // `bank_referenz` (`AcctSvcrRef`) und ist nicht dasselbe: die eine bezeichnet den
      // Auszugsposten, die andere den Vorgang beim Institut.
      `ALTER TABLE umsatz_roh ADD COLUMN eintrag_referenz TEXT`,

      // `Refs.TxId` — die Transaktionskennung der Bank. Sie geht ausdruecklich NICHT in
      // `native_id`: was dort steht, traegt die Dedup beim Reimport, und eine Kennung,
      // die sich beim naechsten Abruf aendert, wuerde echte Buchungen verwerfen. Ob
      // diese hier stabil ist, weiss heute niemand. Sie wird deshalb gesammelt und
      // beobachtet, nicht benutzt.
      `ALTER TABLE umsatz_roh ADD COLUMN transaktions_id TEXT`,

      // `RmtInf.Strd.CdtrRefInf.Ref` — die strukturierte Referenz, mit der ein Zahler
      // eine Rechnung benennt (ISO 11649, die `RF…`-Form). Nicht zu verwechseln mit
      // `glaeubiger_id`: die bezeichnet den Glaeubiger, diese den Vorgang.
      `ALTER TABLE umsatz_roh ADD COLUMN strukturierte_referenz TEXT`,
    ],
  },
  {
    version: 68, // Die Einzelzahlungen hinter einer Sammelbuchung
    sql: [
      // Eine Bank bucht mehrere Zahlungen als EINEN Posten — mehrere gleichzeitig
      // freigegebene Ueberweisungen etwa — und listet die Einzelzahlungen darunter auf.
      // Die Zeile traegt dann die Summe und KEINE Gegenpartei, denn es gibt nicht eine.
      // Bis zum Bibliotheks-Stand b0d0e4e ging dabei jede Einzelangabe verloren; jetzt
      // kommt sie an und faende hier sonst keinen Platz.
      //
      // JSON-TEXTSPALTE und keine eigene Tabelle, und das ist die konservative Wahl:
      // niemand wertet die Posten aus, also gibt es auch keine Abfrage, fuer die eine
      // Tabelle sich lohnte — und welche Schluessel eine solche Tabelle braechte, liesse
      // sich heute nur raten. Verlustfrei weggeschrieben laesst sich spaeter jederzeit
      // normalisieren; nicht abgeholt ist fuer die Vergangenheit verloren. Dasselbe
      // Muster wie `zahlungskonto.inhaber_ids` und die Vertragsmerkmale.
      //
      // Sie steht am BELEG und nicht am Verarbeitungsstand: was die Bank an Zahlungen
      // hinter einem Posten meldet, ist ihre Angabe und aendert sich nie.
      `ALTER TABLE umsatz_roh ADD COLUMN sammelposten TEXT`,
    ],
  },
  {
    version: 69, // Alles, was die Bank zu einer Zahlung sonst noch sagt
    sql: [
      // NAH AN DER BIBLIOTHEK. Bis hierher uebersetzten wir eine Auswahl der Felder von
      // `Transaction`; der Rest fiel beim Abruf auf den Boden. Was ein Institut nur
      // begrenzt vorhaelt, ist danach nicht nachzuholen — deshalb kommt jetzt mit, was
      // ankommt, auch wo es heute nichts auswertet.
      //
      // Die Grenze zwischen eigener Spalte und Sammelfeld ist die AUSSAGE: was ueber die
      // Zahlung etwas sagt, bekommt einen Namen; reine Protokollfelder ohne eigene
      // Aussage wandern nach `bankfelder` und sind dort benannt, statt zu fehlen.

      // Ob die Bank die Zeile GEBUCHT hat: `BOOK`, `PDNG` (nur vorgemerkt), `INFO`
      // (wird nicht gebucht). Nur CAMT. Eine vorgemerkte Zahlung ist keine gebuchte —
      // wer sie mitzaehlt, ueberschaetzt den Stand.
      //
      // `buchungsstand` und NICHT `status`: den Namen traegt schon der
      // Verarbeitungsstand in `umsatz_verarbeitung` (neu / verbucht / verworfen), und
      // das ist eine voellig andere Aussage — die eine kommt von der Bank, die andere
      // von uns. Im SELECT ueber beide Tabellen staenden sie sonst als `r.status` und
      // `v.status` nebeneinander, und ein vertauschtes Mapping faellt dort nicht auf.
      `ALTER TABLE umsatz_roh ADD COLUMN buchungsstand TEXT`,

      // Ob die Zeile eine fruehere aufhebt (`RvslInd`). Nur CAMT. Ein Storno sieht sonst
      // aus wie eine gewoehnliche Gegenbuchung.
      `ALTER TABLE umsatz_roh ADD COLUMN ist_storno INTEGER`,

      // Der Betrag VOR der Umrechnung und der Kurs dazu (`AmtDtls.InstdAmt`,
      // `CcyXchg.XchgRate`). Nur CAMT. Ohne sie steht bei einem Auslandseinkauf nur der
      // Eurobetrag, und was tatsaechlich bezahlt wurde, ist nicht mehr feststellbar.
      //
      // Der Betrag in MINOR UNITS wie ueberall, der Kurs als Fliesskommazahl: ein Kurs
      // ist kein Geld. Ihn auf Cent zu runden naehme ihm die Nachkommastellen, auf die
      // es bei ihm ankommt.
      `ALTER TABLE umsatz_roh ADD COLUMN original_betrag INTEGER`,
      `ALTER TABLE umsatz_roh ADD COLUMN original_waehrung TEXT`,
      `ALTER TABLE umsatz_roh ADD COLUMN wechselkurs REAL`,

      // Was die Bank fuer die Buchung genommen hat (`Chrgs`), wo sie es getrennt
      // ausweist. Nur CAMT.
      `ALTER TABLE umsatz_roh ADD COLUMN gebuehr_betrag INTEGER`,
      `ALTER TABLE umsatz_roh ADD COLUMN gebuehr_waehrung TEXT`,

      // Warum eine Zahlung zurueckkam — Code (`AC04`, `MD01` …) und der Text der Bank
      // (`RtrInf`). Nur CAMT. Eine Rueckgabe ohne Grund ist eine Zahlung, die man nicht
      // erklaeren kann.
      `ALTER TABLE umsatz_roh ADD COLUMN ruecklauf_code TEXT`,
      `ALTER TABLE umsatz_roh ADD COLUMN ruecklauf_text TEXT`,

      // FORMATABHAENGIG wie `umsatzart` und `buchungsschluessel`: MT940 traegt hier die
      // Kundenreferenz aus `:61:`, CAMT die E2E-Referenz. Deutbar ueber das Format am
      // Lauf, und deshalb neben `e2e_referenz` und nicht darin.
      `ALTER TABLE umsatz_roh ADD COLUMN kundenreferenz TEXT`,

      // WAS SONST NOCH KAM. Die Felder ohne eigene Aussage — Primanotennummer,
      // Textschluesselergaenzung, Auftraggeberkennung, SWIFT-Buchungsart, der Kopf einer
      // Sammelbuchung. Als JSON unter den Namen der Bibliothek, damit beim naechsten
      // Stand nichts wieder auf den Boden faellt, nur weil hier keine Spalte dafuer
      // steht. Wer eines davon braucht, holt es heraus und gibt ihm eine.
      `ALTER TABLE umsatz_roh ADD COLUMN bankfelder TEXT`,
    ],
  },
  {
    version: 70, // Vormerkungen: was die Bank kennt und noch nicht gebucht hat
    sql: [
      // EINE EIGENE TABELLE und keine Zeile in `umsatz_roh`, und das ist der ganze Punkt:
      // eine Vormerkung ist keine Zahlung, sondern eine BEOBACHTUNG mit Verfallsdatum —
      // dieselbe Kategorie wie `kontostand_anker` und `depotwert`. In ein bis drei Tagen
      // wird sie zu einer Buchung, moeglicherweise mit anderem Betrag, moeglicherweise
      // gar nicht. Im Ledger stuende dieselbe Zahlung danach zweimal, und der
      // Dublettenfinder haette nichts, woran er sie erkennt: keine stabile Kennung, ein
      // Betrag, der sich noch aendern darf, und bei manchen Instituten nicht einmal ein
      // Datum.
      //
      // `datum` ist deshalb NULLABLE. Eine noch nicht gebuchte CAMT-Zeile kann ganz ohne
      // Datum kommen; das ist kein Fehler, sondern eine Vormerkung ohne Termin.
      //
      // CASCADE auf das Konto: ohne Konto sagt sie nichts. Anders als beim Journal gibt
      // es hier nichts zu ueberleben — der naechste Abruf schriebe sie ohnehin neu.
      `CREATE TABLE IF NOT EXISTS vormerkung (
         id               TEXT PRIMARY KEY,
         zahlungskonto_id TEXT NOT NULL REFERENCES zahlungskonto(id) ON DELETE CASCADE,
         datum            TEXT,
         betrag           INTEGER NOT NULL,
         waehrung         TEXT    NOT NULL,
         gegenpartei      TEXT    NOT NULL DEFAULT '',
         verwendungszweck TEXT    NOT NULL DEFAULT '',
         buchungsstand    TEXT,
         erfasst_am       TEXT    NOT NULL
       )`,
      // Gelesen wird immer je Konto — der Bestand eines Kontos wird bei jedem Abruf
      // vollstaendig ersetzt.
      `CREATE INDEX IF NOT EXISTS ix_vormerkung_konto ON vormerkung(zahlungskonto_id)`,
    ],
  },
  {
    version: 71, // Eine Zahlung, mehrere Belege
    sql: [
      // DER SCHNITT, den die 1:1-Bindung bisher verhindert hat.
      //
      // Bis hierher war `umsatz_roh` nicht das, was sein Name verspricht: eine erkannte
      // Dublette wurde GAR NICHT gespeichert — `ergaenzen` trug fehlende Felder in die
      // vorhandene Zeile nach und die eingehende verschwand. Wer erst aus einer
      // Fremdsoftware importiert und danach dieselben Monate bei der Bank abruft, verlor
      // damit die Bankfassung, und zwar unwiederbringlich.
      //
      // Mit dieser Spalte tragen mehrere Belege dieselbe Zahlung. Nichts wird mehr
      // ueberschrieben; welcher Beleg je Feld gilt, wird beim LESEN entschieden
      // (`application/import/belege.ts`). Damit wird die Zusicherung aus dem
      // GoBD-Abschnitt sogar strenger als vorher: die Ausnahme `ergaenzen` faellt weg,
      // ein Beleg ist ab jetzt wirklich unveraenderlich.
      `ALTER TABLE umsatz_roh ADD COLUMN zahlung_id TEXT`,
      // Jede bestehende Zeile ist ihre eigene Zahlung — das war bisher die Wahrheit und
      // bleibt es. Ohne Bedingung waere das Statement nicht wiederholbar (CLAUDE.md:
      // jedes Statement muss fuer sich wiederholbar sein), und ein zweiter Lauf risse
      // spaeter zugeordnete Belege wieder auseinander.
      `UPDATE umsatz_roh SET zahlung_id = id WHERE zahlung_id IS NULL`,
      // Gelesen wird immer die ganze Gruppe: alle Belege einer Zahlung auf einmal.
      `CREATE INDEX IF NOT EXISTS ix_umsatz_roh_zahlung ON umsatz_roh (zahlung_id)`,
    ],
  },
  {
    version: 72, // Das Faelligkeitsfenster einer Erkennungsregel
    sql: [
      // Vier Spalten fuer zwei Fenster, die sich WIEDERHOLEN — im Gegensatz zu
      // `gueltig_ab`/`gueltig_bis` daneben, die feste Kalenderdaten sind und sagen, wie
      // lange es den Vertrag gab.
      //
      // Der Fall, der sie erzwungen hat: zwei Kfz-Policen bei derselben Versicherung.
      // Gleiche Glaeubiger-ID, gleicher Empfaengername — zu unterscheiden sind sie nur an
      // der Versicherungsnummer im Verwendungszweck und am Faelligkeitstermin. Das erste
      // leistet das Pflichtflag am Merkmal (es steht im JSON von `schluessel` und brauchte
      // deshalb keine Spalte), das zweite diese hier.
      //
      // Zwei Paare und nicht eines: eine Jahrespolice wird im Monat faellig, ein Abo am
      // Tag im Monat. Ein einziges Feld haette die zweite Form nicht ausdruecken koennen.
      // Beide wickeln um (von > bis meint ueber die Grenze hinweg) — das ist Sache des
      // Kerns, das Schema haelt nur die Zahlen.
      //
      // Nullable ohne Vorgabe, weil „nicht gesetzt" hier eine eigene Aussage ist: kein
      // Fenster heisst „egal", und das ist etwas anderes als ein Fenster, das das ganze
      // Jahr umfasst. Eine 1..12-Vorgabe haette den Unterschied eingeebnet.
      `ALTER TABLE vertrag_erkennung ADD COLUMN monat_von INTEGER`,
      `ALTER TABLE vertrag_erkennung ADD COLUMN monat_bis INTEGER`,
      `ALTER TABLE vertrag_erkennung ADD COLUMN tag_von INTEGER`,
      `ALTER TABLE vertrag_erkennung ADD COLUMN tag_bis INTEGER`,
    ],
  },
  {
    version: 73, // Ein Konto stilllegen, statt es loeschen zu muessen
    sql: [
      // Ein Konto, in das je importiert wurde, war ueber die Oberflaeche nie wieder
      // loeschbar: `umsatz_verarbeitung.zahlungskonto_id` steht auf NO ACTION und haengt
      // an JEDER importierten Zahlung — auch an den verbuchten und den verworfenen. Die
      // Buchungen zu loeschen befreit es nicht (der Verweis darauf steht auf SET NULL),
      // und einen Weg, eine Importzeile zu loeschen, gab es im ganzen Programm nicht.
      //
      // Der Ausweg ist in den meisten Faellen aber gar nicht das Loeschen: ein Konto, das
      // es nicht mehr gibt, soll seine Buchungen BEHALTEN und nur aufhoeren, ueberall
      // mitzukommen. Genau das ist diese Spalte.
      //
      // **Sie ist eine Sicht auf die GEGENWART und keine Rechenregel.** Sie entscheidet,
      // was man noch tun kann und was die Gegenwart zeigt — nie eine Zahl ueber die
      // Vergangenheit. Die Analyse zaehlt die Buchungen eines stillgelegten Kontos
      // unveraendert weiter; sonst schriebe ein Klick in der Verwaltung rueckwirkend
      // jeden Monat um. Welche Summe sie mitnimmt, entscheidet deshalb jede Aufrufstelle
      // selbst, nicht diese Spalte — dieselbe Arbeitsteilung wie bei der Kontoklasse.
      //
      // **Positiv benannt und Vorgabe 1**, beides aus demselben Grund wie bei
      // `budgetrelevant`: ein `stillgelegt` waere in einem WHERE eine doppelte Verneinung,
      // und ein fehlender Wert muss JA heissen — sonst faellt mit der Einfuehrung der
      // Spalte der ganze Altbestand aus jeder Liste und die App sieht leer aus.
      //
      // Ein DATUM waere die andere Form gewesen und ist verworfen: es sieht aus wie eine
      // Rechengroesse („seit wann zaehlt es nicht mehr mit") und verlangte damit von jeder
      // Auswertung eine Stichtagsentscheidung, die keine Auswertung hier braucht. Wer den
      // Zeitpunkt wirklich einmal braucht, findet ihn ohnehin nicht hier, sondern an der
      // letzten Buchung.
      `ALTER TABLE zahlungskonto ADD COLUMN aktiv INTEGER NOT NULL DEFAULT 1`,
    ],
  },
  {
    version: 74, // Die Kontogruppen gehen in der Kontoklasse auf
    sql: [
      // Zwei Felder beantworteten dieselbe Frage — „wofuer ist dieses Konto da" —, und
      // nur eines davon galt: die Klasse entscheidet ueber die liquiden Mittel, die
      // Gruppe entschied nichts. Ein Feld, das nichts entscheidet, aber so aussieht, als
      // taete es das, ist die teurere Haelfte: es steht da, man pflegt es, und beim
      // ersten Widerspruch zwischen beiden weiss niemand, welches gemeint war.
      //
      // Die Klasse traegt dafuer seit 2026-09-22 fuenf Werte statt drei (`sparen`,
      // `investment` kommen dazu). Was dabei WEGFAELLT, gehoert benannt: ein Konto lag in
      // beliebig vielen Gruppen und liegt in genau einer Klasse. Wer Konten frei buendeln
      // will, braucht dafuer etwas Neues — und es darf dann wieder nichts entscheiden.
      //
      // Geloescht statt stehengelassen, weil das Alpha-Stadium es erlaubt (siehe
      // CLAUDE.md): eine Tabelle, die kein Code mehr kennt, ist beim naechsten Hinsehen
      // eine Frage, die niemand mehr beantworten kann.
      `DROP TABLE IF EXISTS kontogruppe_konto`,
      `DROP TABLE IF EXISTS kontogruppe`,
    ],
  },
  {
    version: 75, // Trainingslaeufe: jedes Training mit Konfiguration, Kennzahlen und Vorhersagen
    sql: [
      // Bis hierher gab es genau ein Modell und genau eine Messung — die vom letzten
      // Klick. Wer Varianten der Wortauswahl ausprobierte, musste sich die vorige Zahl
      // merken, und selbst dann blieb verborgen, welche ZEILEN eine Aenderung gewonnen
      // oder verloren hat. Je Lauf stehen deshalb Konfiguration, Kennzahlen und die
      // Vorhersage je Pruefzeile da (JSON, gelesen wird immer ganz).
      //
      // Keine Fremdschluessel auf die Buchungen in `vorhersagen`: ein Lauf ist eine
      // Aufzeichnung, und eine geloeschte Buchung soll ihn nicht veraendern. Der
      // Vergleich zweier Laeufe nimmt ohnehin nur Zeilen, die beide kennen.
      `CREATE TABLE IF NOT EXISTS trainingslauf (
        id TEXT PRIMARY KEY,
        zeitpunkt TEXT NOT NULL,
        beispiele INTEGER NOT NULL,
        konfiguration TEXT NOT NULL,
        kennzahlen TEXT,
        vorhersagen TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_trainingslauf_zeitpunkt ON trainingslauf (zeitpunkt)`,
    ],
  },
  {
    version: 76, // Der Ruecklagenstand bekommt eine Geschichte
    sql: [
      // Eine Ruecklage kennt nur ihren laufenden Zyklus: das Ausbuchen setzt `beginn`
      // neu, und was davor galt, ist danach nicht mehr zu rechnen. Zwei Dinge fehlten
      // deshalb: die Rate vergangener Monate (die Kostensicht der Analyse zeigte sie
      // zu niedrig) und die Pruefung, ob ein Kauf vom Angesparten gedeckt war.
      //
      // Die Ausbuchung haelt ab hier fest, wie der Zyklus aussah, den sie beendet hat.
      // Bestehende Zeilen behalten NULL — das heisst „Geschichte unbekannt" und rechnet
      // wie bisher. Rueckwirkend erfunden wird nichts: der fruehere `beginn` ist an
      // der Ruecklage ueberschrieben und aus nichts mehr abzuleiten.
      `ALTER TABLE ruecklage_ausbuchung ADD COLUMN zyklus_beginn TEXT`,
      `ALTER TABLE ruecklage_ausbuchung ADD COLUMN zyklus_ziel INTEGER`,
      `ALTER TABLE ruecklage_ausbuchung ADD COLUMN zyklus_frist INTEGER`,
      `ALTER TABLE ruecklage_ausbuchung ADD COLUMN zyklus_rate INTEGER`,
      // Eine FREIE Ruecklage wurde beim Ausbuchen geloescht — und weil
      // `ruecklage_ausbuchung.ruecklage_id` auf CASCADE steht, ging ihre Ausbuchung im
      // selben Moment mit. Wofuer sie draufging, stand danach nirgends. Sie wird ab
      // hier beendet statt geloescht; das Repository liefert sie nicht mehr aus.
      `ALTER TABLE ruecklage ADD COLUMN beendet_am TEXT`,
    ],
  },
  {
    version: 77, // Vermoegen: Vermoegenswerte und Schulden als Beobachtungen zu Stichtagen
    sql: [
      // Was ein Haushalt besitzt und schuldet, steht nur zum Teil auf Konten. Ein Haus,
      // ein Fahrzeug, der Rueckkaufswert einer Versicherung, ein Kredit: nichts davon
      // hat Buchungen, aus denen sich ein Stand ergaebe. Es hat einen Wert, den jemand
      // ab und zu nachsieht — in der Standmitteilung, im Jahreskontoauszug.
      //
      // Deshalb dasselbe Muster wie beim Depot (v38): ein Stammsatz und daneben die
      // Reihe der Beobachtungen. Eine Beobachtung wird eingetragen und nie
      // ueberschrieben; der Primaerschluessel aus Stammsatz und Stichtag haelt das fest.
      // Kein Saldo, keine Buchung, kein Tilgungsplan — ein Plan waere eine Rechnung,
      // und die stimmt nach der ersten Sondertilgung nicht mehr.
      //
      // `aktiv` heisst wie am Konto „wird noch gefuehrt": ein verkauftes Fahrzeug, ein
      // abgezahlter Kredit. Geloescht wird dafuer nicht — die Reihe ist die einzige
      // Geschichte, die es gibt.
      //
      // Nichts wird abgeloest und nichts ueberfuehrt: die vier Tabellen sind neu.
      `CREATE TABLE IF NOT EXISTS vermoegensgegenstand (
        id TEXT PRIMARY KEY,
        bezeichnung TEXT NOT NULL,
        art TEXT NOT NULL,
        aktiv INTEGER NOT NULL DEFAULT 1
      )`,
      `CREATE TABLE IF NOT EXISTS vermoegenswert (
        gegenstand_id TEXT NOT NULL REFERENCES vermoegensgegenstand(id) ON DELETE CASCADE,
        stichtag TEXT NOT NULL,
        wert INTEGER NOT NULL,
        erfasst_am TEXT NOT NULL,
        PRIMARY KEY (gegenstand_id, stichtag)
      )`,
      // `vertrag_id` und `gegenstand_id` sind Verweise ohne Rechnung: der Vertrag, ueber
      // den die Rate laeuft, und der Vermoegenswert, den der Kredit finanziert. SET NULL
      // statt CASCADE, weil die Schuld bleibt, wenn der Vertrag oder das Haus aus der
      // App verschwindet.
      `CREATE TABLE IF NOT EXISTS verbindlichkeit (
        id TEXT PRIMARY KEY,
        bezeichnung TEXT NOT NULL,
        art TEXT NOT NULL,
        vertrag_id TEXT REFERENCES vertrag(id) ON DELETE SET NULL,
        gegenstand_id TEXT REFERENCES vermoegensgegenstand(id) ON DELETE SET NULL,
        aktiv INTEGER NOT NULL DEFAULT 1
      )`,
      // `restschuld` ist POSITIV: sie sagt, wie viel noch offen ist. Das Vorzeichen
      // setzt erst die Rechnung des Nettovermoegens, an genau einer Stelle.
      `CREATE TABLE IF NOT EXISTS verbindlichkeit_stand (
        verbindlichkeit_id TEXT NOT NULL REFERENCES verbindlichkeit(id) ON DELETE CASCADE,
        stichtag TEXT NOT NULL,
        restschuld INTEGER NOT NULL,
        erfasst_am TEXT NOT NULL,
        PRIMARY KEY (verbindlichkeit_id, stichtag)
      )`,
    ],
  },
  {
    version: 78, // Vorsorgeziel: Stammsatz, Annahmen als Reihe, Zuordnung der Vermoegenswerte
    sql: [
      // Ein Vorsorgeziel beantwortet „wie viel muss am Tag X da sein, und was muss ich
      // dafuer jeden Monat zuruecklegen". Die Rechnung steht im Kern
      // (`core/vorsorge/vorsorge.ts`); gespeichert werden nur ihre Eingaben.
      //
      // Der Stammsatz traegt nur den Namen. Die Zahlen stehen in der Reihe daneben,
      // gueltig AB einem Monat — dasselbe Muster wie `budget_betrag` (v60) und aus
      // demselben Grund: wer heute die Rendite senkt, hat damit nichts ueber das letzte
      // Jahr gesagt. Am Stammsatz gespeichert, waere der Bedarf jedes vergangenen Monats
      // rueckwirkend ein anderer.
      //
      // Alles in heutiger Kaufkraft: eine Inflationsspalte gibt es nicht, die Rendite ist
      // die UEBER der Inflation. In Basispunkten, aus demselben Grund wie Geld in Cent.
      `CREATE TABLE IF NOT EXISTS vorsorgeziel (
        id TEXT PRIMARY KEY,
        bezeichnung TEXT NOT NULL,
        erfasst_am TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS vorsorgeziel_annahme (
        ziel_id TEXT NOT NULL REFERENCES vorsorgeziel(id) ON DELETE CASCADE,
        ab_monat TEXT NOT NULL,
        ziel_monat TEXT NOT NULL,
        wunsch_monatlich INTEGER NOT NULL,
        rente_monatlich INTEGER NOT NULL DEFAULT 0,
        entnahme_monate INTEGER NOT NULL,
        rendite_bp INTEGER NOT NULL,
        PRIMARY KEY (ziel_id, ab_monat)
      )`,
      // Welcher Vermoegenswert zum Ziel zaehlt, kann nur der Nutzer wissen: die
      // Versicherung mit Rueckkaufswert ja, das Fahrzeug nein. SET NULL, weil der
      // Vermoegenswert bleibt, wenn das Ziel geloescht wird.
      //
      // Nichts wird abgeloest und nichts ueberfuehrt: zwei neue Tabellen, eine neue
      // Spalte ohne Vorgabe.
      `ALTER TABLE vermoegensgegenstand ADD COLUMN vorsorgeziel_id TEXT REFERENCES vorsorgeziel(id) ON DELETE SET NULL`,
    ],
  },
  {
    version: 79, // Eine Ruecklage: Sorte, Fundfenster, Ratenreihe, Zuordnung — nur das Schema
    sql: [
      // Erste von drei Stufen, in denen Ruecklage und aufbauendes Budget eine Sache werden
      // (ADR-0006). Diese hier legt NUR das Schema an und fuellt nichts: der Code, der die
      // neuen Spalten liest, rechnet noch nicht danach. Ueberfuehrt wird erst, wenn er es
      // tut — sonst schriebe der alte Code eine Aenderung in die alte Spalte, waehrend die
      // neue schon gefuellt daneben steht, und beide liefen auseinander.
      //
      // `art` sagt, wann die Ruecklage wieder bei null beginnt: `fortlaufend` nie,
      // `abschliessend` wenn der Nutzer sie abschliesst. Ein eigenes Feld und keine Folge
      // der Form (Ziel oder Rate), weil ADR-0006 genau diese beiden Fragen trennt. Die
      // Vorgabe `abschliessend` trifft jede bestehende Zeile richtig: bisher gab es nur
      // Ruecklagen von Hand, und die werden alle ausgebucht.
      `ALTER TABLE ruecklage ADD COLUMN art TEXT NOT NULL DEFAULT 'abschliessend'`,
      // Ab welchem Tag die Kategorie Ausgaben von selbst findet. Ohne dieses Feld kostete
      // nach der Umstellung jeder vergangene Monat anders, weil die Kategorie dann
      // rueckwirkend fuende. NULL heisst bei `abschliessend` „findet nichts ueber die
      // Kategorie", bei `fortlaufend` „ohne Anfang" (wie heute ein aufbauendes Budget).
      // Hier ohne Vorgabe: eine erfundene Grenze waere eine Aussage ueber die
      // Vergangenheit, die niemand getroffen hat.
      `ALTER TABLE ruecklage ADD COLUMN findet_ab TEXT`,
      // Die Reihe der freien Raten, gueltig AB einem Monat — dasselbe Muster wie
      // `budget_betrag` (v58) und aus demselben Grund: eine Aenderung darf die
      // Vergangenheit nicht umschreiben. Mit Ziel bleibt es bei Ziel ÷ Frist.
      `CREATE TABLE IF NOT EXISTS ruecklage_rate (
         ruecklage_id TEXT    NOT NULL REFERENCES ruecklage(id) ON DELETE CASCADE,
         ab_monat     TEXT    NOT NULL,
         betrag       INTEGER NOT NULL,
         PRIMARY KEY (ruecklage_id, ab_monat)
       )`,
      // Welche Ruecklage einen Anteil einer Buchung traegt — nur gebraucht, wo mehrere an
      // derselben Kategorie haengen. Eine eigene Tabelle statt einer Spalte an der
      // Buchung (wie beim Vertrag, v47): bei einer geteilten Buchung gilt sie je Anteil,
      // und die Aufteilungen bekommen bei jedem Speichern neue IDs. Ueber (Buchung,
      // Kategorie) uebersteht sie das Neuschreiben durch das Ledger, ohne dass das Ledger
      // davon weiss. `kategorie_id` NULL heisst die ganze Buchung, `ruecklage_id` NULL
      // „ausdruecklich keine".
      //
      // CASCADE auf allen drei Verweisen: eine Zuordnung ohne ihre Buchung, ihre Kategorie
      // oder ihre Ruecklage beantwortet keine Frage mehr — die Buchung wird dann neu
      // eingeordnet, und das ist richtig. Eine geaenderte Kategorie ist eine neue Frage.
      //
      // Keine Spalte `herkunft`. Der erste Entwurf sah `hand | ausbuchung` vor; die alten
      // Verknuepfungen bleiben aber in `ruecklage_ausbuchung`, und damit gaebe es nur einen
      // Wert. Eine Spalte mit einem einzigen Wert verspricht eine Unterscheidung, die
      // niemand trifft. Kommt eine zweite Herkunft, ist sie verlustfrei nachzuruesten:
      // `ADD COLUMN herkunft TEXT NOT NULL DEFAULT 'hand'` sagt ueber jede bis dahin
      // geschriebene Zeile das Richtige.
      `CREATE TABLE IF NOT EXISTS ruecklage_zuordnung (
         istbuchung_id TEXT NOT NULL REFERENCES ist_buchung(id) ON DELETE CASCADE,
         kategorie_id  TEXT REFERENCES kategorie(id) ON DELETE CASCADE,
         ruecklage_id  TEXT REFERENCES ruecklage(id) ON DELETE CASCADE
       )`,
      // EINE Entscheidung je (Buchung, Kategorie oder ganze Buchung). Ueber einen
      // Ausdruck, weil SQLite NULL in einem UNIQUE als verschieden zaehlt: zwei Zeilen
      // „ganze Buchung" fuer dieselbe Buchung kaemen sonst beide durch.
      `CREATE UNIQUE INDEX IF NOT EXISTS ux_ruecklage_zuordnung
         ON ruecklage_zuordnung (istbuchung_id, IFNULL(kategorie_id, ''))`,
      `CREATE INDEX IF NOT EXISTS ix_ruecklage_zuordnung_ruecklage
         ON ruecklage_zuordnung (ruecklage_id) WHERE ruecklage_id IS NOT NULL`,
    ],
  },
  {
    version: 80, // Eine Ruecklage, Stufe 2: freie Rate in die Reihe, Fundfenster ab heute
    sql: [
      // Zweite von drei Stufen (ADR-0006). Sie laeuft zusammen mit dem Code, der die Reihe
      // und das Fundfenster liest — vorher haette der alte Code eine Aenderung in `rate`
      // geschrieben, waehrend die Reihe schon gefuellt daneben stand.
      //
      // (a) Die freie Rate wird die erste Zeile ihrer Reihe, gueltig ab dem Monat, in dem
      // der laufende Zyklus begann — genau ab da zaehlte `sollRuecklage` sie. Mit Ziel und
      // Frist folgt die Rate weiter aus beiden (Ziel geht vor, wie in `monatsRuecklage`),
      // eine dort zusaetzlich eingetragene Rate wurde nie gelesen und bleibt, wo sie ist.
      // `OR IGNORE`, damit ein zweiter Lauf nichts doppelt anlegt.
      `-- @wennSpalte ruecklage.rate
       INSERT OR IGNORE INTO ruecklage_rate (ruecklage_id, ab_monat, betrag)
         SELECT id, substr(beginn, 1, 7), rate FROM ruecklage
          WHERE rate > 0 AND NOT (IFNULL(ziel, 0) > 0 AND IFNULL(frist_monate, 0) > 0)`,
      // Danach ist `rate` leer, wo die Reihe sie traegt — je Zeile geprueft, nicht
      // angenommen. Die Spalte selbst bleibt, bis sie nachweislich ueberall leer ist.
      `-- @wennSpalte ruecklage.rate
       UPDATE ruecklage SET rate = NULL
        WHERE rate IS NOT NULL
          AND NOT (IFNULL(ziel, 0) > 0 AND IFNULL(frist_monate, 0) > 0)
          AND EXISTS (SELECT 1 FROM ruecklage_rate x
                       WHERE x.ruecklage_id = ruecklage.id
                         AND x.ab_monat = substr(ruecklage.beginn, 1, 7)
                         AND x.betrag = ruecklage.rate)`,
      // (b) Eine laufende Ruecklage mit Kategorie findet ihre Ausgaben ab HEUTE ueber die
      // Kategorie. Nicht ab ihrem Beginn: dann rechnete jeder vergangene Monat anders, weil
      // die Kategorie rueckwirkend faende, was vorher das Budget darueber trug oder was
      // ungeplant war. Ohne Kategorie und beendet bleibt `findet_ab` leer — dort sucht
      // niemand ueber eine Kategorie. Die Uhr steht hier ausnahmsweise in der Migration:
      // sie laeuft in einer Transaktion genau einmal, und der Tag ist das, was gemeint ist.
      `UPDATE ruecklage SET findet_ab = date('now', 'localtime')
        WHERE findet_ab IS NULL AND art = 'abschliessend'
          AND beendet_am IS NULL AND kategorie_id IS NOT NULL`,
    ],
  },
  {
    version: 81, // Eine Ruecklage, Stufe 3: die aufbauenden Budgets werden Ruecklagen
    sql: [
      // Dritte von drei Stufen (ADR-0006). Ein aufbauendes Budget ist eine Ruecklage, die
      // weiterlaeuft (`art = 'fortlaufend'`), und zieht mit DERSELBEN Id in die Tabelle
      // `ruecklage` um — so findet jede Einordnung, die auf die Id zeigt, ihr Ziel wieder.
      //
      //   • `findet_ab` bleibt NULL. Bei einer fortlaufenden heisst das „ohne Anfang": die
      //     Kategorie gehoert ihr zu jedem Datum, so wie die Einordnung das Budget immer
      //     behandelt hat. Die Kosten zaehlen weiter erst ab `beginn` (Teil B des Entwurfs,
      //     Abschnitt 4).
      //   • `beginn` ist der Start des Budgets. Fehlt er (nur in einer von Hand geaenderten
      //     Datei), der erste Betragsmonat, sonst der laufende Monat — NOT NULL verlangt
      //     einen Tag, erfunden wird darueber hinaus nichts.
      //   • Die Bezeichnung ist der Name der Kategorie; das Budget hatte keinen eigenen.
      //     Ist die Kategorie verwaist (nur mit abgeschalteten Fremdschluesseln moeglich),
      //     bleibt die Kategorie leer und der Name „Rücklage".
      //   • Das Konto wird uebernommen, wenn es das Konto noch gibt; sonst leer — dann ist
      //     die Ruecklage reine Rechnung, und es gibt keinen Anspruch auf einem Konto, das
      //     es nicht mehr gibt.
      //
      // `OR IGNORE`: steht schon eine Ruecklage mit dieser Id da (theoretisch, eine Id ist
      // eine UUID), wird nichts ueberschrieben. Das Budget bleibt dann unten stehen.
      `INSERT OR IGNORE INTO ruecklage
         (id, bezeichnung, ziel, frist_monate, rate, beginn, kategorie_id, konto_id, beendet_am, art, findet_ab)
         SELECT b.id,
                COALESCE(k.name, 'Rücklage'),
                NULL, NULL, NULL,
                COALESCE(b.start,
                         (SELECT MIN(x.ab_monat) FROM budget_betrag x WHERE x.budget_id = b.id) || '-01',
                         strftime('%Y-%m-01', 'now', 'localtime')),
                k.id, z.id, NULL, 'fortlaufend', NULL
           FROM budget b
           LEFT JOIN kategorie k ON k.id = b.kategorie_id
           LEFT JOIN zahlungskonto z ON z.id = b.konto_id
          WHERE b.art = 'aufbauend'`,
      // Die Betragsreihe wird die Ratenreihe — Zeile fuer Zeile, mit ihrem Monat. Nur fuer
      // eine Ruecklage, die das Budget wirklich ist: fortlaufend, ohne Fundanfang und mit
      // dem Beginn, den die Zeile oben schreibt. Eine fremde Ruecklage mit derselben Id
      // bekommt so keine Raten untergeschoben.
      `INSERT OR IGNORE INTO ruecklage_rate (ruecklage_id, ab_monat, betrag)
         SELECT x.budget_id, x.ab_monat, x.betrag
           FROM budget_betrag x
           JOIN budget b ON b.id = x.budget_id AND b.art = 'aufbauend'
           JOIN ruecklage r ON r.id = b.id AND r.art = 'fortlaufend' AND r.findet_ab IS NULL
                           AND r.ziel IS NULL AND r.beendet_am IS NULL`,
      // Abgeraeumt wird nur, was je Zeile geprueft ueberfuehrt ist. Die Betraege
      // AUSDRUECKLICH zuerst: in der Schemasitzung sind die Fremdschluessel aus, ein
      // CASCADE nimmt sie also nicht mit — und eine Zeile, deren Gegenstueck in der Reihe
      // fehlt, bleibt stehen.
      `DELETE FROM budget_betrag
        WHERE budget_id IN (SELECT b.id FROM budget b
                              JOIN ruecklage r ON r.id = b.id AND r.art = 'fortlaufend'
                             WHERE b.art = 'aufbauend')
          AND EXISTS (SELECT 1 FROM ruecklage_rate y
                       WHERE y.ruecklage_id = budget_betrag.budget_id
                         AND y.ab_monat = budget_betrag.ab_monat
                         AND y.betrag = budget_betrag.betrag)`,
      // Das Budget nur, wenn seine Ruecklage dasteht und keine seiner Betragszeilen
      // uebrig ist. Bleibt eines stehen, geht nichts verloren; `BudgetRepository.alle()`
      // liest es nicht mehr und meldet es.
      `DELETE FROM budget
        WHERE art = 'aufbauend'
          AND EXISTS (SELECT 1 FROM ruecklage r WHERE r.id = budget.id AND r.art = 'fortlaufend')
          AND NOT EXISTS (SELECT 1 FROM budget_betrag x WHERE x.budget_id = budget.id)`,
    ],
  },
  {
    version: 82, // Ruecklage: Kauf und Nutzungsdauer fuer die Anzeige des Wertverlusts — nur das Schema
    sql: [
      // Eine Ruecklage, die einen Gegenstand ersetzen soll, kann sagen, wann er gekauft
      // wurde, was er kostete und wie lange er haelt. Daraus zeigt die Liste, wie viel er
      // bis heute an Wert verloren hat — neben dem Stand, nicht statt seiner. GERECHNET
      // wird damit nichts: Stand, Raten, Kosten, Ergebnis und Kontobelegung bleiben, wie
      // sie sind.
      //
      // Drei Spalten an `ruecklage` und keine eigene Tabelle: es sind Angaben genau einer
      // Ruecklage, ohne Reihe und ohne Geschichte. Alle drei NULL heisst „nichts
      // angegeben"; dass es alle drei oder keine sind, prueft die Anwendung, wie bei Ziel
      // und Frist. Nichts wird ueberfuehrt — es gibt nichts, woraus es kaeme; erfunden
      // wird kein Kaufdatum.
      `ALTER TABLE ruecklage ADD COLUMN kauf_datum TEXT`,
      `ALTER TABLE ruecklage ADD COLUMN kauf_preis INTEGER`,
      `ALTER TABLE ruecklage ADD COLUMN nutzungsdauer_monate INTEGER`,
    ],
  },
  {
    version: 83, // Ein Depot waehlt, ob es zum Vorsorgeziel zaehlt, und kennt sein Verrechnungskonto
    sql: [
      // Bis hierher zaehlte JEDES Depot zum Vorsorgeziel (`vorsorgevermoegen`). Ab jetzt
      // entscheidet es der Nutzer je Depot, in derselben Form wie beim Vermoegenswert (v78):
      // ein Verweis auf das Ziel, SET NULL, weil das Depot bleibt, wenn das Ziel geht.
      `ALTER TABLE depot ADD COLUMN vorsorgeziel_id TEXT REFERENCES vorsorgeziel(id) ON DELETE SET NULL`,
      // Das Verrechnungskonto: das Zahlungskonto, ueber das gekauft und verkauft wird. Ohne
      // Vorbelegung — welches Konto es ist, weiss die Bank nicht zu sagen und die App raet
      // nicht. SET NULL, weil ein geloeschtes Konto das Depot nicht mitnimmt.
      `ALTER TABLE depot ADD COLUMN verrechnungskonto_id TEXT REFERENCES zahlungskonto(id) ON DELETE SET NULL`,
      // Ueberfuehrt wird der heutige Zustand, damit sich keine Zahl aendert: jedes
      // bestehende Depot zaehlt zum vorhandenen Ziel. Es gibt eines je Haushalt; gibt es
      // mehrere (nur aus einem fremden Bestand), dasselbe, das die Use-Cases nehmen — das
      // zuerst angelegte. Ohne Ziel bleibt die Spalte leer: das Anlegen des Ziels ordnet
      // dann alle Depots zu (`vorsorgezielFestlegen`). `IS NULL` haelt es wiederholbar.
      `UPDATE depot
          SET vorsorgeziel_id = (SELECT id FROM vorsorgeziel ORDER BY erfasst_am, id LIMIT 1)
        WHERE vorsorgeziel_id IS NULL
          AND EXISTS (SELECT 1 FROM vorsorgeziel)`,
    ],
  },
  {
    version: 84, // Die Zahlungsregel geht im Vertrag auf
    sql: [
      // Bis hierher stand ein Vertrag in ZWEI Tabellen: Konditionen in `vertrag`, die
      // Zahlung (Betrag, Rhythmus, erste Faelligkeit, Konto) in `zahlungsregel`, verknuepft
      // ueber `vertrag_id`. Geschrieben hat die Regel nur noch `vertragAnlegen`; eine Regel
      // ohne Vertrag liess sich in der App weder anlegen noch bearbeiten. Was beide betraf
      // (das Ende einer Kuendigung), haette an zwei Stellen stehen muessen. Jetzt traegt
      // der Vertrag die Zahlung selbst, und die Planung baut ihre Regel aus ihm.
      //
      // Alle sechs Spalten nullable: `ALTER TABLE` kann kein NOT NULL ohne Vorgabe, und
      // einen Betrag erfindet niemand. Ein Vertrag ohne Betrag plant nichts.
      `ALTER TABLE vertrag ADD COLUMN betrag INTEGER`,
      `ALTER TABLE vertrag ADD COLUMN rhythmus TEXT`,
      `ALTER TABLE vertrag ADD COLUMN erste_zahlung TEXT`,
      `ALTER TABLE vertrag ADD COLUMN charakter TEXT`,
      `ALTER TABLE vertrag ADD COLUMN konto_id TEXT REFERENCES zahlungskonto(id) ON DELETE SET NULL`,
      `ALTER TABLE vertrag ADD COLUMN gegenkonto_id TEXT REFERENCES zahlungskonto(id) ON DELETE SET NULL`,

      // 1. Eine Regel OHNE Vertrag (oder mit einem Verweis ins Leere) wird ein eigener
      //    Vertrag, mit der Id der Regel. So etwas kann aus der frueheren Planung stammen:
      //    der Ausblick plant es bis heute, bearbeiten laesst es sich nirgends — als
      //    Vertrag schon. Ein Dauervertrag, weil niemand weiss, ob es kuendbar ist, und
      //    eine Kuendigungswarnung aus dem Nichts falsch waere; mit Zielkonto eine
      //    Umbuchung. Erfunden wird sonst nichts: Beginn ist die erste Faelligkeit, eine
      //    Erkennungsregel entsteht nicht. Konto und Kategorie nur, wenn es sie noch gibt.
      `-- @wennTabelle zahlungsregel
       INSERT OR IGNORE INTO vertrag
         (id, anbieter, beginn, verlaengerung, status, art, kategorie_id,
          betrag, rhythmus, erste_zahlung, charakter, konto_id, gegenkonto_id)
         SELECT r.id, r.bezeichnung, r.startdatum, 'keine', 'aktiv',
                CASE WHEN r.charakter = 'Umschichtung'
                      AND EXISTS (SELECT 1 FROM zahlungskonto z WHERE z.id = r.gegenkonto_id)
                     THEN 'umbuchung' ELSE 'dauervertrag' END,
                (SELECT k.id FROM kategorie k WHERE k.id = r.kategorie_id),
                r.betrag, r.rhythmus, r.startdatum, r.charakter,
                (SELECT z.id FROM zahlungskonto z WHERE z.id = r.konto_id),
                (SELECT z.id FROM zahlungskonto z WHERE z.id = r.gegenkonto_id)
           FROM zahlungsregel r
          WHERE r.vertrag_id IS NULL
             OR NOT EXISTS (SELECT 1 FROM vertrag v WHERE v.id = r.vertrag_id)`,

      // 2. Traegt ein Vertrag MEHRERE Regeln (das Schema erlaubte es, die App erzeugte es
      //    nie), bleibt die erste bei ihm — dieselbe, die `vertragAktualisieren` nahm: die
      //    mit der fruehesten Faelligkeit. Jede weitere wird ein eigener Vertrag mit den
      //    Konditionen des ersten und dem Namen der Regel; still zusammengelegt wird
      //    nichts. Die Erkennungsregel bleibt beim urspruenglichen Vertrag.
      `-- @wennTabelle zahlungsregel
       INSERT OR IGNORE INTO vertrag
         (id, anbieter, vertragsnummer, inhaber_id, beginn, mindestlaufzeit_monate,
          verlaengerung, verlaengerung_monate, kuendigungsfrist_monate, status, notizen,
          kategorie_id, art, betrag, rhythmus, erste_zahlung, charakter, konto_id, gegenkonto_id)
         SELECT r.id, r.bezeichnung, v.vertragsnummer, v.inhaber_id, v.beginn, v.mindestlaufzeit_monate,
                v.verlaengerung, v.verlaengerung_monate, v.kuendigungsfrist_monate, v.status, v.notizen,
                COALESCE((SELECT k.id FROM kategorie k WHERE k.id = r.kategorie_id), v.kategorie_id),
                v.art, r.betrag, r.rhythmus, r.startdatum, r.charakter,
                (SELECT z.id FROM zahlungskonto z WHERE z.id = r.konto_id),
                (SELECT z.id FROM zahlungskonto z WHERE z.id = r.gegenkonto_id)
           FROM zahlungsregel r
           JOIN vertrag v ON v.id = r.vertrag_id
          WHERE EXISTS (SELECT 1 FROM zahlungsregel e
                         WHERE e.vertrag_id = r.vertrag_id
                           AND (e.startdatum < r.startdatum
                                OR (e.startdatum = r.startdatum AND e.id < r.id)))`,

      // 3. Die erste Regel zieht in ihren Vertrag. `betrag IS NULL` haelt es wiederholbar
      //    und laesst die Vertraege aus 1. und 2. in Ruhe. Die Kategorie des Vertrags
      //    gilt; nur wo er keine hat, die der Regel — beide schrieb die App immer gleich.
      `-- @wennTabelle zahlungsregel
       UPDATE vertrag
          SET (betrag, rhythmus, erste_zahlung, charakter, konto_id, gegenkonto_id, kategorie_id) =
              (SELECT r.betrag, r.rhythmus, r.startdatum, r.charakter,
                      (SELECT z.id FROM zahlungskonto z WHERE z.id = r.konto_id),
                      (SELECT z.id FROM zahlungskonto z WHERE z.id = r.gegenkonto_id),
                      COALESCE(vertrag.kategorie_id,
                               (SELECT k.id FROM kategorie k WHERE k.id = r.kategorie_id))
                 FROM zahlungsregel r
                WHERE r.vertrag_id = vertrag.id
                ORDER BY r.startdatum, r.id LIMIT 1)
        WHERE betrag IS NULL
          AND EXISTS (SELECT 1 FROM zahlungsregel r WHERE r.vertrag_id = vertrag.id)`,

      // 4. Abgeraeumt wird je Zeile nur, was geprueft ueberfuehrt ist: die Zahlung steht
      //    an einem Vertrag mit der Id der Regel (1. und 2.) oder an ihrem Vertrag (3.).
      `-- @wennTabelle zahlungsregel
       DELETE FROM zahlungsregel
        WHERE EXISTS (SELECT 1 FROM vertrag v
                       WHERE (v.id = zahlungsregel.id OR v.id = zahlungsregel.vertrag_id)
                         AND v.betrag = zahlungsregel.betrag
                         AND v.rhythmus = zahlungsregel.rhythmus
                         AND v.erste_zahlung = zahlungsregel.startdatum
                         AND v.charakter = zahlungsregel.charakter)`,

      // 5. Die Tabelle faellt nur LEER. Bleibt eine Zeile stehen (eine Id, die es als
      //    Vertrag schon gab), bleibt die Tabelle mit ihr — gelesen wird sie nicht mehr,
      //    verloren ist nichts.
      `-- @wennLeer zahlungsregel
       DROP TABLE zahlungsregel`,
    ],
  },
  {
    version: 85, // Einen Vertrag kuendigen: das Ende als Datum
    sql: [
      // Ein gekuendigter Vertrag liess sich bis hierher nur LOESCHEN. Damit gingen die
      // Zuordnungen seiner Zahlungen mit, und sein Vorschlag kam wieder, weil nur ein
      // bestehender Vertrag ihn verdeckt. Jetzt bleibt er stehen und traegt ein Ende.
      //
      // Ein Datum und kein Status: eine Kuendigung wirkt fast immer in der Zukunft
      // („zum 31. Maerz"), und bis dahin wird weiter gezahlt und geplant. Ob ein Vertrag
      // gekuendigt oder schon beendet ist, haengt dann nur noch am Tag, an dem man fragt —
      // `vertragsstatus` leitet es ab. Ein gespeicherter Status daneben waere ein zweites
      // Feld auf dieselbe Frage.
      //
      // Das Ende steht an EINER Stelle. Seit v84 traegt der Vertrag seine Zahlung selbst,
      // und die Regel, die die Planung liest, wird aus ihm gebaut und nimmt das Ende mit
      // (`regelAusVertrag`, `vertragsende`).
      `ALTER TABLE vertrag ADD COLUMN ende TEXT`,
      // Die alte Spalte `status` hat keine Stelle im Programm je auf etwas anderes als
      // 'aktiv' gesetzt. Ob der Bestand trotzdem einen anderen Wert traegt, laesst sich
      // vorher nicht nachsehen (keine Echtdaten in der Entwicklung) — deshalb wird ein
      // solcher Wert nicht weggeworfen, sondern in die einzige Form uebersetzt, die es
      // jetzt gibt: „nicht mehr aktiv, spaetestens seit heute". Das Datum ist eine
      // Untergrenze und keine Auskunft; wer es genauer weiss, traegt es im Dialog nach.
      // Wiederholbar ueber `ende IS NULL`, und `@wennSpalte`, weil v86 die Spalte fallen
      // laesst.
      `-- @wennSpalte vertrag.status
       UPDATE vertrag SET ende = date('now')
       WHERE status <> 'aktiv' AND ende IS NULL`,
    ],
  },
  {
    version: 86, // Der Vertragsstatus ist abgeleitet und nicht mehr gespeichert
    sql: [
      // Getrennt von v85, weil die die Spalte ein letztes Mal liest: bricht ein Lauf
      // zwischen beiden ab, faende eine wiederholte v85 sonst ein Statement gegen eine
      // Spalte, die es nicht mehr gibt (siehe `adapters/persistence/CLAUDE.md`).
      `ALTER TABLE vertrag DROP COLUMN status`,
    ],
  },
  {
    version: 87, // Ruecklage: wofuer zurueckgelegt wird — Wertverlust oder Sparrate, gewaehlt statt abgeleitet
    sql: [
      // Der Bereich zeigt seine Ruecklagen in zwei Gruppen. Einen Tag lang folgte die
      // Gruppe daraus, ob Kaufangaben eingetragen waren; jetzt waehlt der Nutzer sie, und
      // sie steht an der Ruecklage. GERECHNET wird damit nichts.
      //
      // Jede bestehende Ruecklage ist eine Sparrate — bis auf die, an denen schon Kauf und
      // Nutzungsdauer stehen: die hat jemand ausdruecklich eingetragen, damit ihr
      // Wertverlust gezeigt wird (v82), und genau diese Aussage wird ueberfuehrt. Erraten
      // wird nichts: ohne die drei Angaben bleibt es bei der Sparrate.
      `ALTER TABLE ruecklage ADD COLUMN gruppe TEXT NOT NULL DEFAULT 'sparrate'`,
      `UPDATE ruecklage SET gruppe = 'wertverlust'
        WHERE kauf_datum IS NOT NULL AND kauf_preis IS NOT NULL AND nutzungsdauer_monate IS NOT NULL
          AND art = 'abschliessend'`,
    ],
  },
  {
    version: 88, // Ruecklage: ein Anfangsbestand, den kein Monat kostet — nur das Schema
    sql: [
      // Ein Wertverlust rechnet vom Wert zurueck: was die Sache VOR dem Beginn der
      // Ruecklage schon verloren hat, steht als Stand da. Als Rate nachgetragen kostete es
      // vergangene Monate; deshalb ist es ein Bestand am Beginn des Zyklus und keine
      // Zufuehrung. NULL heisst null — jede bestehende Ruecklage rechnet wie vorher, und
      // gesetzt wird der Wert erst, wenn jemand einen Wertverlust anlegt oder speichert.
      //
      // Die zweite Spalte haelt ihn am Abschluss fest, wie Ziel, Frist und Rate (v76):
      // sonst verloere der abgeschlossene Zyklus ihn, und seine Monate kosteten danach anders.
      `ALTER TABLE ruecklage ADD COLUMN anfangsbestand INTEGER`,
      `ALTER TABLE ruecklage_ausbuchung ADD COLUMN zyklus_anfang INTEGER`,
    ],
  },
  {
    version: 89, // Ruecklage: die Buchung des Kaufs an einem Wertverlust — nur das Schema
    sql: [
      // Ein Wertverlust braucht keine Kategorie mehr: er steht fuer EINE Sache, und was
      // ihm gehoert, ist die Buchung, mit der sie gekauft wurde — gewaehlt im Dialog. Sie
      // faellt damit aus den Budgets und aus den Kosten ihres Monats; die Sache kostet
      // ueber die Raten. NULL heisst „keine gewaehlt": jede bestehende Ruecklage rechnet
      // wie vorher, und eine bestehende Kategorie bleibt stehen, bis jemand sie loest.
      //
      // SET NULL und nicht CASCADE: eine geloeschte Buchung nimmt nur die Verknuepfung
      // mit — Wert, Stichtag und Haltbarkeit der Sache bleiben, der Abschluss ebenso.
      //
      // Die zweite Spalte haelt sie am Abschluss fest, wie den Anfangsbestand (v88):
      // beginnt die Ruecklage fuer die naechste Sache neu, bleibt der alte Kauf, was er war.
      `ALTER TABLE ruecklage ADD COLUMN kauf_buchung_id TEXT REFERENCES ist_buchung(id) ON DELETE SET NULL`,
      `ALTER TABLE ruecklage_ausbuchung ADD COLUMN zyklus_kauf_buchung_id TEXT REFERENCES ist_buchung(id) ON DELETE SET NULL`,
    ],
  },
  {
    version: 90, // Das Budget mit Uebertrag ist wieder ein Budget: die Ruecklagen, die weiterlaufen, ziehen um
    sql: [
      // Migration 81 hatte aus dem aufbauenden Budget eine Ruecklage gemacht, die
      // weiterlaeuft. Fuer den Nutzer ist es ein Budget geblieben — eines fuer
      // Unregelmaessiges —, und zwei Bereiche zaehlten seither dieselbe Sache. Jetzt steht
      // es wieder in `budget` (Art `uebertrag`) und rechnet dort; die Ruecklage kennt nur
      // noch, was abgeschlossen wird.
      //
      // Zwei Spalten braucht das Budget dafuer, beide leer an jedem monatlichen:
      //   • `bezeichnung` — ein Name, den die Ruecklage trug und der NICHT der Name ihrer
      //     Kategorie ist. Ein Budget heisst sonst wie seine Kategorie; der eigene Name
      //     wird ueberfuehrt und nicht weggenommen.
      //   • `traegt_ab`   — ab welchem Tag es die Ausgaben seiner Kategorie traegt, aus
      //     `findet_ab`. Leer heisst „ohne Anfang", wie bei den frueheren aufbauenden.
      `ALTER TABLE budget ADD COLUMN bezeichnung TEXT`,
      `ALTER TABLE budget ADD COLUMN traegt_ab TEXT`,
      // Ueberfuehrt wird, was ein Budget SEIN KANN: eine laufende Ruecklage mit Kategorie
      // und freier Rate, ohne Abschluss in ihrer Geschichte, an deren Kategorie kein
      // Budget haengt und keine fruehere, die weiterlaeuft (je Kategorie gibt es ein
      // Budget). Mit DERSELBEN Id, damit ein Verweis sein Ziel wiederfindet. `start` ist
      // der Beginn auf den Tag: ab ihm zaehlen Betraege und Ausgaben, wie vorher.
      // Das Konto nur, wenn es das Konto noch gibt (wie in v81).
      `INSERT OR IGNORE INTO budget (id, kategorie_id, konto_id, art, start, bezeichnung, traegt_ab)
         SELECT r.id, k.id, z.id, 'uebertrag', r.beginn,
                CASE WHEN r.bezeichnung = k.name THEN NULL ELSE r.bezeichnung END,
                r.findet_ab
           FROM ruecklage r
           JOIN kategorie k ON k.id = r.kategorie_id
           LEFT JOIN zahlungskonto z ON z.id = r.konto_id
          WHERE r.art = 'fortlaufend' AND r.beendet_am IS NULL
            AND IFNULL(r.ziel, 0) = 0 AND IFNULL(r.frist_monate, 0) = 0
            AND IFNULL(r.anfangsbestand, 0) = 0
            AND EXISTS (SELECT 1 FROM ruecklage_rate x WHERE x.ruecklage_id = r.id)
            AND NOT EXISTS (SELECT 1 FROM ruecklage_ausbuchung a WHERE a.ruecklage_id = r.id)
            AND NOT EXISTS (SELECT 1 FROM budget b WHERE b.kategorie_id = r.kategorie_id AND b.id <> r.id)
            AND NOT EXISTS (SELECT 1 FROM ruecklage f
                             WHERE f.art = 'fortlaufend' AND f.kategorie_id = r.kategorie_id AND f.id <> r.id
                               AND (f.beginn < r.beginn OR (f.beginn = r.beginn AND f.id < r.id)))`,
      // Die Ratenreihe wird die Betragsreihe — Zeile fuer Zeile, mit ihrem Monat. Nur fuer
      // ein Budget, das die Ruecklage wirklich ist (beide stehen noch nebeneinander).
      `INSERT OR IGNORE INTO budget_betrag (budget_id, ab_monat, betrag)
         SELECT x.ruecklage_id, x.ab_monat, x.betrag
           FROM ruecklage_rate x
           JOIN ruecklage r ON r.id = x.ruecklage_id AND r.art = 'fortlaufend'
           JOIN budget b ON b.id = r.id AND b.art = 'uebertrag'`,
      // Eine ausdrueckliche Zuordnung zu einer ueberfuehrten sagt jetzt „keine Ruecklage":
      // der Anteil geht dann an den Ruecklagen vorbei zum naechsten Budget hinauf, und das
      // ist das Budget, das sie geworden ist. Geloescht, wartete er wieder auf die uebrigen
      // Ruecklagen an seiner Kategorie. (In der Schemasitzung sind die Fremdschluessel aus;
      // ein CASCADE naehme die Zeile sonst beim Abraeumen unten mit.)
      `UPDATE ruecklage_zuordnung SET ruecklage_id = NULL
        WHERE ruecklage_id IN (SELECT r.id FROM ruecklage r
                                 JOIN budget b ON b.id = r.id AND b.art = 'uebertrag'
                                WHERE r.art = 'fortlaufend')`,
      // Abgeraeumt wird nur, was je Zeile geprueft ueberfuehrt ist — erst die Raten mit
      // ihrem Gegenstueck, dann die Ruecklage, wenn keine ihrer Raten uebrig ist.
      `DELETE FROM ruecklage_rate
        WHERE ruecklage_id IN (SELECT r.id FROM ruecklage r
                                 JOIN budget b ON b.id = r.id AND b.art = 'uebertrag'
                                WHERE r.art = 'fortlaufend')
          AND EXISTS (SELECT 1 FROM budget_betrag y
                       WHERE y.budget_id = ruecklage_rate.ruecklage_id
                         AND y.ab_monat = ruecklage_rate.ab_monat
                         AND y.betrag = ruecklage_rate.betrag)`,
      `DELETE FROM ruecklage
        WHERE art = 'fortlaufend'
          AND EXISTS (SELECT 1 FROM budget b WHERE b.id = ruecklage.id AND b.art = 'uebertrag')
          AND NOT EXISTS (SELECT 1 FROM ruecklage_rate x WHERE x.ruecklage_id = ruecklage.id)`,
      // Was kein Budget sein kann (mit Ziel, eine zweite an derselben Kategorie, eine
      // neben einem Budget), bleibt eine Ruecklage und wird eine, die abgeschlossen wird
      // — eine andere Sorte gibt es nicht mehr. Ihre Kategorie traegt sie weiter wie
      // bisher: wo `findet_ab` leer „ohne Anfang" hiess, steht jetzt ein Tag vor jeder
      // Buchung, denn leer heisst bei dieser Sorte „findet nichts". Die Kosten jedes
      // Monats bleiben dieselben (beide Sorten rechnen die max-Regel); ihr STAND zaehlt
      // die Rate eines Monats kuenftig erst ab dem Folgemonat.
      `UPDATE ruecklage SET findet_ab = '1900-01-01'
        WHERE art = 'fortlaufend' AND findet_ab IS NULL
          AND NOT EXISTS (SELECT 1 FROM budget b WHERE b.id = ruecklage.id)`,
      `UPDATE ruecklage SET art = 'abschliessend'
        WHERE art = 'fortlaufend'
          AND NOT EXISTS (SELECT 1 FROM budget b WHERE b.id = ruecklage.id)`,
    ],
  },
  {
    version: 91, // Vormerkung: Glaeubiger-ID und Gegen-IBAN — nur das Schema
    sql: [
      // Die Vorschau rechnet eine Rate heraus, die als Vormerkung schon im Stand steckt,
      // und erkennt die Vormerkung an denselben Merkmalen wie eine Buchung. Zwei davon
      // fehlten: die Glaeubiger-ID (Vertraege, die nur an ihr haengen) und die IBAN der
      // Gegenseite (geplante Umbuchungen, erkannt am Weg). Beide NULLABLE: nicht jede
      // Bank nennt sie, und eine Vormerkung ohne sie bleibt, was sie war. Der Bestand
      // wird bei jedem Abruf ohnehin vollstaendig ersetzt — es gibt nichts zu ueberfuehren.
      `ALTER TABLE vormerkung ADD COLUMN glaeubiger_id TEXT`,
      `ALTER TABLE vormerkung ADD COLUMN gegenpartei_iban TEXT`,
    ],
  },
  {
    version: 92, // Geraete: wer am Server angemeldet ist (nur das Schema, die App benutzt es nicht)
    sql: [
      // Die Tabelle gehoert dem Server (`server/geraete.ts`): ein Geraet meldet sich dort mit
      // einem Token an, und der Betreiber gibt es am Server frei. Die Desktop-App legt sie
      // mit an, weil beide Seiten dieselbe Kette fahren und eine Kette nicht verzweigt —
      // sie schreibt und liest nie hinein.
      //
      // Gespeichert wird nur der SHA-256 des Tokens, nie das Token selbst: wer die Datei hat,
      // soll sich damit nicht als Geraet ausgeben koennen. Der Freigabecode steht nur,
      // solange das Geraet wartet, und wird mit der Freigabe geleert.
      `CREATE TABLE IF NOT EXISTS geraet (
         id TEXT PRIMARY KEY,
         name TEXT NOT NULL,
         token_hash TEXT NOT NULL UNIQUE,
         freigabecode TEXT,
         angelegt_am TEXT NOT NULL,
         freigegeben_am TEXT,
         zuletzt_am TEXT,
         widerrufen_am TEXT
       )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS ux_geraet_freigabecode ON geraet(freigabecode) WHERE freigabecode IS NOT NULL`,
    ],
  },
  {
    version: 93, // Geraete: Art (Geraet oder Agent) und Rechte — nur das Schema, die App benutzt es nicht
    sql: [
      // Zwei Arten von Zugaengen, streng getrennt: ein Geraet (App, Handy) ruft die Leitung,
      // ein Agent liest ueber `/mcp` (`server/mcp/`). Die Art entscheidet, WOHIN ein Token
      // gilt; die Rechte sagen, WAS ein Agent dort darf (JSON-Liste, bei einem Geraet leer).
      // Alle bestehenden Zeilen sind Geraete — die Vorgabe trifft sie ohne Umbau, und die
      // Pruefung (CHECK) haelt eine dritte Art fern, bevor sie im Code vergessen wird.
      `ALTER TABLE geraet ADD COLUMN art TEXT NOT NULL DEFAULT 'geraet' CHECK (art IN ('geraet', 'agent'))`,
      `ALTER TABLE geraet ADD COLUMN rechte TEXT NOT NULL DEFAULT '[]'`,
    ],
  },
  {
    version: 94, // Server-Geheimnisse: was nur der Server haelt (zuerst das Server-Passwort) — nur das Schema, die App benutzt es nicht
    sql: [
      // Eine Tabelle fuer Dinge, die am Server liegen und ueber keine Leitung zurueckkommen:
      // heute der Hash des Server-Passworts (`server/passwort.ts`), mit Stufe 3b die
      // Produktnummer der DK und die PIN der Bankzugaenge. Schluessel-Wert statt einer Spalte
      // je Geheimnis, weil jedes weitere nur ein Eintrag ist und keine Migration braucht —
      // eine Migrationskette verzweigt nicht, und die App legt die Tabelle mit an.
      //
      // `name` ist der Schluessel (`passwort`, spaeter `dk.produktnummer` …) und steht im
      // Code als Konstante; `wert` ist je nach Eintrag ein Hash oder der Klartext, den die
      // Datenbank selbst verschluesselt haelt (SQLCipher) — wer ihn braucht, um ihn zu
      // BENUTZEN (PIN), kann ihn nicht hashen, und wer ihn nur PRUEFT (Passwort), speichert
      // nur den Hash. `geaendert_am` sagt, seit wann, ohne den Wert zu zeigen. Die App
      // schreibt und liest nie hinein; kein Export liest sie.
      `CREATE TABLE IF NOT EXISTS server_geheimnis (
         name TEXT PRIMARY KEY CHECK (name <> ''),
         wert TEXT NOT NULL,
         geaendert_am TEXT NOT NULL
       )`,
    ],
  },
  {
    version: 95, // Passkeys je Geraet und der Eingang eines Geraets - nur das Schema, die App benutzt es nicht
    sql: [
      // Das Fenster (Browser, vom Server ausgeliefert) entsperrt sich mit einem Passkey
      // (WebAuthn: Face ID, Touch ID oder Geraetecode; `server/passkey.ts`). Die Tabelle
      // gehoert dem Server; die Desktop-App legt sie mit an, weil eine Kette nicht
      // verzweigt, und benutzt sie nie - ihr Schutz ist die Passphrase.
      //
      // Gespeichert wird, was zur PRUEFUNG noetig ist und nichts Geheimes: die
      // Credential-ID, der OEFFENTLICHE Schluessel (COSE, base64url) und der Zaehler der
      // Signaturen. Der private Schluessel verlaesst das Geraet nie. Mehrere Passkeys je
      // Geraet sind moeglich (z. B. zweites Geraet im selben Schluesselbund), daher eine
      // eigene Tabelle statt einer Spalte.
      `CREATE TABLE IF NOT EXISTS geraet_passkey (
         id TEXT PRIMARY KEY CHECK (id <> ''),
         geraet_id TEXT NOT NULL REFERENCES geraet(id),
         oeffentlicher_schluessel TEXT NOT NULL,
         zaehler INTEGER NOT NULL DEFAULT 0,
         transporte TEXT NOT NULL DEFAULT '[]',
         angelegt_am TEXT NOT NULL,
         zuletzt_am TEXT
       )`,
      `CREATE INDEX IF NOT EXISTS ix_geraet_passkey_geraet ON geraet_passkey(geraet_id)`,
      // Wie sich ein Geraet angemeldet hat: 'fenster' (mit Cookie, `POST /api/anmelden` mit
      // `cookie: true`) oder 'app' (Token im Kopf, die Desktop-App). Ein Fenster-Geraet darf
      // nie mit dem Token im Kopf rufen (es braucht seinen Passkey), und genau das haelt
      // diese Spalte fest. NULL heisst: vor dieser Migration angelegt, die Art ist nicht
      // bekannt - der Server stuft ein solches Geraet beim ersten Cookie-Aufruf zum
      // Fenster hoch (`server/passkey.ts`). Keine Vorgabe: ein falsch geratener Wert waere
      // schlimmer als ein ehrliches „unbekannt".
      `ALTER TABLE geraet ADD COLUMN eingang TEXT CHECK (eingang IN ('app', 'fenster'))`,
    ],
  },
  {
    version: 96, // Zeitplan des taeglichen Abrufs am Server: Einstellung, Zustand je Zugang und der Schalter am Zugang - nur das Schema, die App benutzt es nicht
    sql: [
      // Der Schalter „Taeglich automatisch abrufen" ist eine Eigenschaft des ZUGANGS und steht
      // deshalb an `bankzugang` und nicht in der Zustandstabelle: er wird beim Einrichten
      // gesetzt, bevor es einen Lauf gibt, er geht mit dem Zugang (Loeschen, Speichern) und
      // reist ueber dieselbe Leitung wie jedes Feld des Zugangs. Vorgabe AUS: es gibt Banken,
      // die bei jedem Abruf eine Bestaetigung verlangen, und nachts ginge dort nichts als
      // Push-Nachrichten ins Leere. Keine Zustimmung ohne Frage. Eine Einstellung, kein
      // Geheimnis; kein Export liest `bankzugang`. In der Desktop-App ist die Spalte
      // vorhanden und ohne Wirkung - nur der Server ruft ohne Menschen ab.
      `ALTER TABLE bankzugang ADD COLUMN taeglicher_abruf INTEGER NOT NULL DEFAULT 0 CHECK (taeglicher_abruf IN (0, 1))`,
      // Zwei Tabellen, die dem Server gehoeren (die App legt sie mit an, weil eine Kette nicht
      // verzweigt, und benutzt sie nie). Bewusst WEDER `server_geheimnis` (dort liegen
      // Geheimnisse, und ein Zustand, den die Oberflaeche zeigt, gehoert nicht in diese
      // Tabelle) NOCH `einstellung`: die Einstellungen der App wandern in Konfigurationsexport
      // und -import, und der Zeitplan eines Servers soll nie in den Bestand eines anderen
      // Geraets geraten.
      //
      // Eine Zeile Einstellung (id = 1): ob der Zeitplan an ist, um wie viel Uhr (Berlin,
      // `HH:MM`) und an welchem Tag er zuletzt gestartet ist - das haelt „hoechstens einmal je
      // Tag" auch ueber einen Neustart des Servers.
      `CREATE TABLE IF NOT EXISTS server_zeitplan (
         id INTEGER PRIMARY KEY CHECK (id = 1),
         an INTEGER NOT NULL DEFAULT 1 CHECK (an IN (0, 1)),
         uhrzeit TEXT NOT NULL DEFAULT '06:00',
         letzter_start_tag TEXT
       )`,
      `INSERT OR IGNORE INTO server_zeitplan (id) VALUES (1)`,
      // Der Zustand je Bankzugang: der letzte Lauf des Zeitplans und seit wann eine Freigabe
      // der Bank fehlt. Mit Fremdschluessel, damit ein geloeschter Zugang seinen Zustand
      // mitnimmt. `ergebnis` ist ein fester Wortschatz (die Oberflaeche uebersetzt ihn),
      // `fehler` der Schluessel eines FachlicherFehler - nie ein Text der Bank.
      `CREATE TABLE IF NOT EXISTS server_zeitplan_zugang (
         zugang_id TEXT PRIMARY KEY REFERENCES bankzugang(id) ON DELETE CASCADE,
         lauf_am TEXT,
         ergebnis TEXT CHECK (ergebnis IN ('ok', 'freigabeNoetig', 'pinFehlt', 'fehler', 'uebersprungen')),
         fehler TEXT,
         freigabe_seit TEXT
       )`,
    ],
  },
  {
    version: 97, // Index auf ist_buchung.transfer_id: der Buchungsdialog fragt die Beine einer Umbuchung gezielt
    sql: [
      // Der Buchungsdialog zeigt zu einem Bein einer Umbuchung das Gegenbein und nimmt beim
      // Loeschen die Belege aller Beine mit. Bis 2026-12-13 las er dafuer das ganze Ledger und
      // suchte die `transfer_id` darin; jetzt fragt er nach ihr (`nachTransfer`), und ohne
      // Index waere das wieder ein Lauf ueber jede Buchung. Ein TEILindex: die meisten
      // Buchungen sind keine Umbuchung und tragen keine `transfer_id`; die Frage
      // `transfer_id = $1` schliesst NULL ohnehin aus, damit nimmt SQLite den Teilindex.
      // Nur ein Index, keine Daten: wiederholbar und ohne Folgen fuer den Bestand.
      `CREATE INDEX IF NOT EXISTS ix_ist_buchung_transfer ON ist_buchung (transfer_id) WHERE transfer_id IS NOT NULL`,
    ],
  },
  {
    version: 98, // Budgets: die Art darf ab einem Monat wechseln, und ein Budget mit Uebertrag bringt Angespartes mit
    sql: [
      // Beim Anlegen schon angespart (`Budget.anfangsbestand`), wie `ruecklage.anfangsbestand`
      // (v88). Leer an jedem bestehenden Budget: keines hat etwas mitgebracht, also rechnet
      // jedes wie vorher.
      `ALTER TABLE budget ADD COLUMN anfangsbestand INTEGER`,
      // Die WECHSEL der Art, je mit dem Monat, ab dem sie gelten - eine Reihe wie
      // `budget_betrag`. `budget.art` bleibt und sagt, womit das Budget begonnen hat; eine
      // Reihe, die auch den Anfang truege, stuende daneben und koennte widersprechen. Deshalb
      // gibt es hier nichts zu ueberfuehren: kein Budget hat bisher gewechselt, die leere
      // Tabelle IST der Bestand.
      `CREATE TABLE IF NOT EXISTS budget_artwechsel (
         budget_id TEXT NOT NULL REFERENCES budget(id) ON DELETE CASCADE,
         ab_monat TEXT NOT NULL,
         art TEXT NOT NULL CHECK (art IN ('monatlich', 'uebertrag')),
         PRIMARY KEY (budget_id, ab_monat)
       )`,
    ],
  },
  {
    version: 99, // Vertrag behalten: der Kuendigungstermin, fuer den entschieden ist - nur das Schema
    sql: [
      // Wer einen Vertrag vor dem Kuendigungstermin bewusst behaelt, soll dazu nicht weiter
      // erinnert werden, zum naechsten Termin aber wieder (`wirdBehalten` in
      // `core/vertraege/vertrag.ts`). Deshalb der Termin selbst und kein Ja/Nein: ein
      // Schalter bliebe stehen und verschwiege auch den naechsten. Leer heisst „noch nicht
      // entschieden" - genau das ist jeder bestehende Vertrag, zu ueberfuehren gibt es nichts.
      `ALTER TABLE vertrag ADD COLUMN behalten_zum TEXT`,
    ],
  },
  {
    version: 100, // Vertrag: der Tag, an dem der Turnus zuletzt gewechselt hat - nur das Schema
    sql: [
      // Welche Faelligkeit eine Zahlung begleicht, wird am Datum gemessen. Nach einem Wechsel
      // von monatlich auf jaehrlich sieht die letzte Monatsrate dort aus wie eine frueh bezahlte
      // Jahresrate; erst dieser Tag trennt beide (`gebuchteFaelligkeiten`). Leer heisst „kein
      // Wechsel bekannt" - jeder bestehende Vertrag, zu ueberfuehren gibt es nichts.
      `ALTER TABLE vertrag ADD COLUMN turnus_seit TEXT`,
    ],
  },
  {
    version: 101, // Vertrag behalten: die Spalte aus v99 wieder weg
    sql: [
      // Nach Kuendigen oder Behalten fragt die App nicht mehr: ein Vertrag gilt als behalten, bis
      // ihn jemand beendet (`vertrag.ende`). Was hier stand, war nur die Antwort auf diese Frage;
      // ohne sie sagt der Termin nichts mehr, zu ueberfuehren ist deshalb nichts. Ausgeliefert
      // war die Spalte in keiner Fassung.
      `ALTER TABLE vertrag DROP COLUMN behalten_zum`,
    ],
  },
  {
    version: 102, // Ruecklagen: Ziel und Endmonat duerfen sich ab einem Monat aendern - nur das Schema
    sql: [
      // Die AENDERUNGEN, je mit dem Monat, ab dem sie gelten - eine Reihe wie
      // `budget_artwechsel` (v98). `ruecklage.ziel` und `frist_monate` bleiben und sagen, womit
      // der laufende Zyklus begonnen hat; truege die Reihe auch den Anfang, stuende er zweimal
      // da. Zu ueberfuehren ist nichts: bisher galt ein geaendertes Ziel seit dem Beginn und
      // steht deshalb schon als Anfang da, die leere Tabelle IST der Bestand.
      //
      // `ziel` ist hier das GANZE Ziel, den Anfangsbestand eingeschlossen, und `bis_monat` ein
      // Monat statt einer Zahl von Monaten: beides so, wie es eingetragen wurde.
      `CREATE TABLE IF NOT EXISTS ruecklage_zielaenderung (
         ruecklage_id TEXT NOT NULL REFERENCES ruecklage(id) ON DELETE CASCADE,
         ab_monat TEXT NOT NULL,
         ziel INTEGER NOT NULL CHECK (ziel > 0),
         bis_monat TEXT NOT NULL,
         PRIMARY KEY (ruecklage_id, ab_monat)
       )`,
    ],
  },
];
