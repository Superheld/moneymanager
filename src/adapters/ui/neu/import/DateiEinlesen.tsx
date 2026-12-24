// Eine Datei einlesen: welches Konto der Datei wohin gehört, was aus ihren Kategorien wird, und
// was darin steht. Danach warten die Zeilen unter „Zu erledigen"; ein Kontostand ändert sich erst
// mit dem Verbuchen. Gelesen wird die Datei auf diesem Gerät.
//
// Ein weggelassenes Konto fällt überall heraus, auch aus der Vorschau: zählte sie es weiter mit,
// stimmte ihre Zahl für niemanden.

import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Kategorie } from "../../../../application";
import {
  fremdkategorienInDatei,
  kontoMatchVorschlag,
  quelleKeyFuer,
  vorbelegteZuordnung,
  waehleAdapter,
  type ImportErgebnis,
  type KontoMatch,
  type UebernahmeErgebnis,
  type UebernahmeKonto,
} from "../../../../application/import";
// Melden sich beim Laden selbst an: der Export aus Finanzguru und der eigene Bestandsexport.
import "../../../import/finanzguruAdapter";
import "../../../import/bestandsAdapter";
import { importUebernehmen, stammdaten } from "../../../dienstzugang";
import { fehlerNachricht, useDatum } from "../../bausteine/einstellungenKontext";
import { Aufklapper } from "../bausteine/Bedienung";
import { Blatt } from "../bausteine/Blatt";
import { Formular, Textfeld, Wahlfeld } from "../bausteine/Formular";
import { Kategorienblatt } from "../bausteine/Kategorienwahl";
import { Knopf } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { useRahmen } from "../bausteine/rahmenKontext";
import { Klage } from "../bausteine/Schreiben";
import { WeitereZeilen } from "../bausteine/WeitereZeilen";
import { Betrag } from "../bausteine/Zahlen";
import { Wofuerfeld, type Wofuer } from "../konten/Wofuerfeld";

interface Gelesen {
  readonly dateiname: string;
  readonly datei: ImportErgebnis;
  readonly konten: readonly { readonly id: string; readonly name: string }[];
  readonly kategorien: readonly Kategorie[];
  readonly matches: readonly KontoMatch[];
}

export function DateiEinlesen({ onSchliessen }: { onSchliessen: () => void }) {
  const { t } = useTranslation();
  const eingabe = useRef<HTMLInputElement>(null);
  const [gelesen, setGelesen] = useState<Gelesen | null>(null);
  const [klage, setKlage] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [ergebnis, setErgebnis] = useState<UebernahmeErgebnis | null>(null);

  const lesen = async (datei: File) => {
    setKlage(null);
    setLaeuft(true);
    try {
      // Rohe Bytes: die Quelle entscheidet selbst, wie sie sie liest (eine .xlsx ist ein ZIP).
      const inhalt = await datei.arrayBuffer().then((b) => new Uint8Array(b), () => null);
      // Der Browser sagt es auf Englisch und nur ungefähr; hier genügt, dass es nicht ging.
      if (!inhalt) return setKlage(t("neu.einlesen.unlesbar"));
      const adapter = waehleAdapter(inhalt);
      if (!adapter) return setKlage(t("neu.einlesen.nichtErkannt"));
      const e = adapter.lies(inhalt);
      if (e.umsaetze.length === 0) return setKlage(e.warnungen[0] ?? t("neu.einlesen.leer"));
      const { konten, kategorien } = await stammdaten();
      setGelesen({ dateiname: datei.name, datei: e, konten: konten.map((k) => ({ id: k.id, name: k.bezeichnung })), kategorien, matches: kontoMatchVorschlag(e.umsaetze, konten) });
    } catch (e) {
      setKlage(fehlerNachricht(t, e));
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <Blatt titel={t("neu.einlesen.titel")} stelle={ergebnis ? "fertig" : gelesen ? "zuordnen" : "waehlen"} onSchliessen={onSchliessen}>
      {ergebnis ? (
        <Fertig e={ergebnis} />
      ) : gelesen ? (
        <Zuordnen g={gelesen} onFertig={setErgebnis} />
      ) : (
        <>
          <p>{t("neu.einlesen.welche")}</p>
          <input
            ref={eingabe}
            type="file"
            hidden
            aria-label={t("neu.einlesen.waehlen")}
            accept=".xlsx,.json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/json"
            onChange={(e) => {
              const datei = e.target.files?.[0];
              // Dieselbe Datei noch einmal zu wählen, soll wieder etwas auslösen.
              e.target.value = "";
              if (datei) void lesen(datei);
            }}
          />
          <Klage fehler={klage} />
          <Knopf gesperrt={laeuft} onKlick={() => eingabe.current?.click()}>
            {t(laeuft ? "neu.einlesen.liest" : "neu.einlesen.waehlen")}
          </Knopf>
        </>
      )}
    </Blatt>
  );
}

const NEU = "neu";
const NICHT = "nicht";

interface Ziel {
  /** `NEU`, `NICHT` oder die Kennung eines Kontos. */
  readonly wohin: string;
  readonly name: string;
  readonly wofuer: Wofuer;
}

/** So viele Zeilen der Vorschau stehen auf einmal da. */
const VORSCHAU = 25;

function Zuordnen({ g, onFertig }: { g: Gelesen; onFertig: (e: UebernahmeErgebnis) => void }) {
  const { t } = useTranslation();
  const [ziele, setZiele] = useState<Record<string, Ziel>>(() => Object.fromEntries(g.matches.map((m) => [m.quelleKey, { wohin: m.kontoId ?? NEU, name: m.neu?.bezeichnung ?? m.quelleName ?? "", wofuer: "" }])));
  // Vorbelegt über die ganze Datei: eine Wahl überlebt so das Weglassen und Wiederdazunehmen eines Kontos.
  const [zuordnung, setZuordnung] = useState<Record<string, string>>(() => vorbelegteZuordnung(fremdkategorienInDatei(g.datei.umsaetze, g.kategorien)));
  const setzen = (key: string, a: Partial<Ziel>) => setZiele((z) => ({ ...z, [key]: { ...z[key], ...a } }));

  const dabei = g.matches.filter((m) => ziele[m.quelleKey].wohin !== NICHT);
  const nicht = g.matches.length - dabei.length;
  const umsaetze = useMemo(() => {
    const weg = new Set(g.matches.filter((m) => ziele[m.quelleKey].wohin === NICHT).map((m) => m.quelleKey));
    return weg.size === 0 ? g.datei.umsaetze : g.datei.umsaetze.filter((u) => !weg.has(quelleKeyFuer(u.kontoIban)));
  }, [g, ziele]);
  const befund = useMemo(() => fremdkategorienInDatei(umsaetze, g.kategorien), [umsaetze, g]);

  const einlesen = async () => {
    if (umsaetze.length === 0) return t("neu.einlesen.keinKonto");
    const konten: UebernahmeKonto[] = [];
    for (const m of dabei) {
      const z = ziele[m.quelleKey];
      if (z.wohin !== NEU) konten.push({ quelleKey: m.quelleKey, kontoId: z.wohin });
      else if (!z.wofuer) return t("neu.bank.wofuerFehlt", { name: z.name });
      else konten.push({ quelleKey: m.quelleKey, neu: { bezeichnung: z.name.trim(), typ: m.neu?.typ ?? "Giro", klasse: z.wofuer, ...(m.neu?.iban ? { iban: m.neu.iban } : {}) } });
    }
    onFertig(await importUebernehmen({ quelle: g.datei.quelle, dateiname: g.dateiname, zeitpunkt: new Date().toISOString(), rohUmsaetze: umsaetze, konten, fremdkategorien: zuordnung }));
  };

  return (
    <>
      <p className="n-leise">{g.dateiname}</p>
      {g.datei.warnungen.length > 0 && (
        <Liste>
          {g.datei.warnungen.map((w, i) => (
            <Zeile key={i} name={w} />
          ))}
        </Liste>
      )}
      <Formular knopf={t("neu.einlesen.knopf", { count: umsaetze.length })} onSpeichern={einlesen} satz={nicht > 0 ? t("neu.einlesen.ohne", { count: nicht }) : undefined}>
        {g.matches.map((m) => {
          const z = ziele[m.quelleKey];
          const name = m.quelleName ?? m.quelleKey;
          return (
            <Block key={m.quelleKey} titel={name || t("neu.einlesen.ohneNamen")}>
              <Wahlfeld
                name={t("neu.einlesen.wohin", { count: m.anzahl })}
                wert={z.wohin}
                onAendern={(wohin) => setzen(m.quelleKey, { wohin })}
                optionen={[{ wert: NEU, text: t("neu.bank.alsNeues") }, ...g.konten.map((k) => ({ wert: k.id, text: t("neu.einlesen.auf", { name: k.name }) })), { wert: NICHT, text: t("neu.einlesen.nicht") }]}
              />
              {z.wohin === NEU && (
                <>
                  <Textfeld name={t("neu.konto.name")} wert={z.name} onAendern={(n) => setzen(m.quelleKey, { name: n })} pflicht hoechstens={60} />
                  <Wofuerfeld wert={z.wofuer} onAendern={(wofuer) => setzen(m.quelleKey, { wofuer })} />
                </>
              )}
            </Block>
          );
        })}
      </Formular>
      {befund.zeilen.length > 0 && <Kategorien befund={befund} kategorien={g.kategorien} zuordnung={zuordnung} onAendern={setZuordnung} />}
      <Vorschau umsaetze={umsaetze} kategorien={g.kategorien} zuordnung={zuordnung} />
    </>
  );
}

function Kategorien({
  befund,
  kategorien,
  zuordnung,
  onAendern,
}: {
  befund: ReturnType<typeof fremdkategorienInDatei>;
  kategorien: readonly Kategorie[];
  zuordnung: Record<string, string>;
  onAendern: (z: Record<string, string>) => void;
}) {
  const { t } = useTranslation();
  const [offen, setOffen] = useState<string | null>(null);
  const namen = new Map(kategorien.map((k) => [k.id, k.name]));
  const ohne = befund.zeilen.filter((z) => !zuordnung[z.fremdName]).length;
  const setzen = (id: string | null) => {
    const { [offen!]: _weg, ...rest } = zuordnung;
    onAendern(id ? { ...rest, [offen!]: id } : rest);
    setOffen(null);
  };
  return (
    // Zugeklappt sagt die Zeile trotzdem, dass etwas ohne Ziel ist: das ist der Fall, für den es die Liste gibt.
    <Aufklapper text={ohne > 0 ? t("neu.einlesen.kategorienOhne", { count: ohne }) : t("neu.einlesen.kategorien", { count: befund.zeilen.length })}>
      <Liste>
        {befund.zeilen.map((z) => (
          <Zeile
            key={z.fremdName}
            name={z.fremdName}
            klein={t("neu.einlesen.buchungen", { count: z.anzahl })}
            wert={namen.get(zuordnung[z.fremdName]) ?? t("neu.einlesen.offen")}
            onKlick={() => setOffen(z.fremdName)}
          />
        ))}
      </Liste>
      {offen !== null && (
        <Kategorienblatt
          kategorien={{ wert: kategorien, laedt: false }}
          onNochmal={() => {}}
          gewaehlt={zuordnung[offen]}
          betrag={-1}
          schreiben={{ laeuft: false, fehler: null, schreiben: async () => true }}
          onWahl={setzen}
          onSchliessen={() => setOffen(null)}
        />
      )}
    </Aufklapper>
  );
}

function Vorschau({ umsaetze, kategorien, zuordnung }: { umsaetze: ImportErgebnis["umsaetze"]; kategorien: readonly Kategorie[]; zuordnung: Record<string, string> }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const [bis, setBis] = useState(VORSCHAU);
  const namen = new Map(kategorien.map((k) => [k.id, k.name]));
  // Was die Datei sagt und was daraus wird: nur ihr Wort zu zeigen, beantwortete die halbe Frage.
  const wort = (u: ImportErgebnis["umsaetze"][number]) => {
    if (u.istUmbuchung) return t("neu.buchung.umbuchung");
    const fremd = u.kategorieHinweis?.trim();
    return (fremd && namen.get(zuordnung[fremd])) || (fremd ? t("neu.einlesen.offenBei", { name: fremd }) : t("neu.buchung.ohneKategorie"));
  };
  return (
    <Aufklapper text={t("neu.einlesen.vorschau", { count: umsaetze.length })}>
      <Liste>
        {umsaetze.slice(0, bis).map((u, i) => (
          <Zeile key={i} name={u.gegenpartei || t("neu.buchung.ohneNamen")} klein={`${datum.mitJahr(u.buchungstag)}, ${wort(u)}`} wert={<Betrag cent={u.betrag} vorzeichen />} />
        ))}
      </Liste>
      <WeitereZeilen geladen={Math.min(bis, umsaetze.length)} treffer={umsaetze.length} laedt={false} onLaden={() => setBis(bis + VORSCHAU)} />
    </Aufklapper>
  );
}

function Fertig({ e }: { e: UebernahmeErgebnis }) {
  const { t } = useTranslation();
  const { oeffnen } = useRahmen();
  return (
    <>
      <Block titel={e.neu > 0 ? t("neu.einlesen.neu", { count: e.neu }) : t("neu.einlesen.nichtsNeues")}>
        <Liste>
          {e.duplikate > 0 && <Zeile name={t("neu.einlesen.schonDa")} wert={e.duplikate} />}
          {e.ergaenzt > 0 && <Zeile name={t("neu.einlesen.ergaenzt")} wert={e.ergaenzt} />}
          {e.angelegteKonten > 0 && <Zeile name={t("neu.einlesen.neueKonten")} wert={e.angelegteKonten} />}
          {e.ohneKonto > 0 && <Zeile name={t("neu.einlesen.ohneKonto")} wert={e.ohneKonto} />}
        </Liste>
      </Block>
      {e.neu > 0 && (
        <>
          <p>{t("neu.einlesen.wieWeiter")}</p>
          <Knopf onKlick={() => oeffnen("aufgaben")}>{t("neu.einlesen.zuErledigen")}</Knopf>
        </>
      )}
    </>
  );
}
