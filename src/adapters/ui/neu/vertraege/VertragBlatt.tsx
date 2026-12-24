// Das Blatt eines Vertrags: was er kostet, neue Buchungen zum Abhaken, bis wann er kündbar ist,
// was bisher gezahlt wurde. Der Stift ändert ihn. Ob man ihn behält, fragt die App nicht: er
// läuft, bis ihn jemand beendet.
//
// Zu öffnen aus den Verträgen und dem Blatt einer Buchung; jenes kennt diese
// Datei nicht, der Rahmen reicht sie ihm (`bausteine/rahmenKontext.ts`).

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { betrifft, VERTRAGSSEITE_HOECHSTENS, type Kurzzeile, type Vertragsblatt } from "../../../../application";
import { vertragsblatt, vertragskategorieUebertragen, vertragZuordnenVonHand, zuordnungsvorschlaege } from "../../../dienstzugang";
import { useAenderung } from "../../bausteine/aenderungen";
import { useDatum, useGeld } from "../../bausteine/einstellungenKontext";
import { useSeitenweise } from "../../bausteine/useSeitenweise";
import { Abhakliste, useNachruecken } from "../bausteine/Abhakliste";
import { Aufklapper } from "../bausteine/Bedienung";
import { Blatt } from "../bausteine/Blatt";
import { BuchungBlatt, type Buchungswahl } from "../bausteine/BuchungBlatt";
import { Buchungszeile, useBuchungsname } from "../bausteine/Buchungszeile";
import { HAENGT_AN_ALLEM, inSeiten, useFrisch } from "../bausteine/frisch";
import { Knopf, Knopfreihe } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Rueckfrage } from "../bausteine/Rueckfrage";
import { Saeulen } from "../bausteine/Saeulen";
import { Klage } from "../bausteine/Schreiben";
import { WeitereZeilen } from "../bausteine/WeitereZeilen";
import { Betrag, GrosseZahl } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Fehlgeschlagen, Geladenes, Laedt } from "../bausteine/Zustaende";
import { ErkennungBlatt } from "./Erkennungsregel";
import { useAntwort, useKontosatz, type VertragAngabe } from "./teile";
import { VertragAendern, VertragBeenden } from "./VertragAendern";

/** Das Blatt als Liste, die seitenweise wächst: geblättert wird in den angesehenen Buchungen. */
interface Seite {
  readonly treffer: number;
  readonly zeilen: readonly Kurzzeile[];
  /** `null` heisst „gibt es nicht mehr" und ist eine Antwort, kein Fehler. */
  readonly blatt: Vertragsblatt | null;
}

export function VertragBlatt({ vertrag, onSchliessen }: { vertrag: VertragAngabe; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const holen = async (seite: { ab: number; anzahl: number }): Promise<Seite> => {
    const blatt = await vertragsblatt(vertrag.id, seite, heute());
    return { treffer: blatt?.uebrige.treffer ?? 0, zeilen: blatt?.uebrige.zeilen ?? [], blatt };
  };
  const liste = useSeitenweise<Kurzzeile, Seite>((seite) => inSeiten(holen, seite, VERTRAGSSEITE_HOECHSTENS), {
    schluessel: vertrag.id,
    filter: [],
    anzahl: VERTRAGSSEITE_HOECHSTENS,
    zeilenId: (z) => z.id,
  });
  useAenderung((m) => {
    if (betrifft(m, HAENGT_AN_ALLEM)) void liste.neuLaden();
  });
  const [buchung, setBuchung] = useState<Buchungswahl | null>(null);
  const [offen, setOffen] = useState<"aendern" | "beenden" | "erkennung" | "kategorie" | null>(null);
  const oeffnen = (z: Kurzzeile) => setBuchung({ id: z.id, name: z.name });
  const s = liste.stand;
  const v = s?.blatt;
  return (
    <Blatt titel={v?.name ?? vertrag.name} stelle={vertrag.id} onSchliessen={onSchliessen} onBearbeiten={v ? () => setOffen("aendern") : undefined}>
      {!s ? (
        liste.laedt ? (
          <Laedt />
        ) : (
          <Fehlgeschlagen onNochmal={() => void liste.neuLaden()} />
        )
      ) : !v ? (
        <p>{t("neu.vertraege.weg")}</p>
      ) : (
        <>
          <Kopf v={v} />
          {v.ansehen.treffer > 0 && (
            <Block titel={t("neu.vertraege.ansehen", { count: v.ansehen.treffer })}>
              <Abhakliste zeilen={v.ansehen.zeilen} treffer={v.ansehen.treffer} onAnsehen={oeffnen} />
            </Block>
          )}
          <Angaben v={v} />
          {!v.ende && (
            <Knopf zweit onKlick={() => setOffen("beenden")}>
              {t("neu.vertraege.beenden")}
            </Knopf>
          )}
          <Verlauf v={v} />
          {(s.zeilen.length > 0 || v.ansehen.treffer === 0) && (
            <Block titel={t("neu.vertraege.bisher")}>
              <Liste leer={t("neu.vertraege.keineBuchungen")}>
                {s.zeilen.map((z) => (
                  <Buchungszeile key={z.id} zeile={z} mitJahr onKlick={() => oeffnen(z)} />
                ))}
              </Liste>
              <WeitereZeilen geladen={s.zeilen.length} treffer={s.treffer} laedt={liste.laedt} onLaden={liste.weitereLaden} />
            </Block>
          )}
          <Aufklapper text={t("neu.vertraege.fehltEine")}>
            <Passende id={v.id} />
          </Aufklapper>
          <Aufklapper>
            <Liste>
              {v.art === "umbuchung" ? (
                <Zeile name={t("neu.vertraege.erkennung")} klein={t("neu.vertraege.erkennungUmbuchung")} />
              ) : (
                <Zeile name={t("neu.vertraege.erkennung")} weiter={t("neu.ansehen")} onKlick={() => setOffen("erkennung")} />
              )}
              {v.kategorie && v.art !== "umbuchung" && s.treffer + v.ansehen.treffer > 0 && (
                <Zeile name={t("neu.vertraege.uebertragen.titel")} klein={v.kategorie.name} weiter={t("neu.aendern")} onKlick={() => setOffen("kategorie")} />
              )}
            </Liste>
          </Aufklapper>
        </>
      )}
      {buchung && <BuchungBlatt buchung={buchung} ausVertrag={vertrag.id} onSchliessen={() => setBuchung(null)} />}
      {offen === "aendern" && v && <VertragAendern v={v} onSchliessen={() => setOffen(null)} onEntfernt={onSchliessen} />}
      {offen === "erkennung" && <ErkennungBlatt vertrag={vertrag} onSchliessen={() => setOffen(null)} />}
      {offen === "kategorie" && s && v?.kategorie && (
        <Rueckfrage
          titel={t("neu.vertraege.uebertragen.frage", { name: v.kategorie.name })}
          knopf={t("neu.vertraege.uebertragen.knopf")}
          onTun={() => vertragskategorieUebertragen(v.id)}
          onFertig={() => setOffen(null)}
          onSchliessen={() => setOffen(null)}
        >
          <p>{t("neu.vertraege.uebertragen.folge", { count: s.treffer + v.ansehen.treffer })}</p>
          <p>{t("neu.vertraege.uebertragen.bleibt")}</p>
        </Rueckfrage>
      )}
      {offen === "beenden" && v && <VertragBeenden v={v} onFertig={() => setOffen(null)} onSchliessen={() => setOffen(null)} />}
    </Blatt>
  );
}

function Kopf({ v }: { v: Vertragsblatt }) {
  const { t } = useTranslation();
  const kontosatz = useKontosatz();
  const unter = [v.rhythmus && t(`neu.vertraege.turnus.${v.rhythmus}`), kontosatz(v.art, v.konto?.name, v.nachKonto?.name)].filter(Boolean).join(", ");
  return <GrosseZahl wert={v.betrag === undefined ? t("neu.vertraege.ohneBetrag") : <Betrag cent={v.betrag} vorzeichen={v.art === "einnahme"} />} unter={unter} />;
}

function Angaben({ v }: { v: Vertragsblatt }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const k = v.kuendigung;
  const n = v.naechste;
  return (
    <Liste leer={t("neu.vertraege.ohneBetragText")}>
      {n && (
        <Zeile
          name={t("neu.vertraege.naechste")}
          klein={n.ueberfaelligSeit ? t("neu.vertraege.ueberfaellig", { datum: datum.mitJahr(n.ueberfaelligSeit) }) : n.vorgemerkt ? t("neu.uebersicht.vorgemerkt") : n.gebucht && t("neu.uebersicht.schonGebucht")}
          wert={datum.mitJahr(n.datum)}
        />
      )}
      {v.betrag !== undefined && !v.konto && <Zeile name={t("neu.vertraege.ohneKonto")} klein={t("neu.vertraege.ohneKontoText")} />}
      {v.imJahr !== undefined && <Zeile name={t("neu.vertraege.imJahr")} wert={<Betrag cent={v.imJahr} />} />}
      {v.kategorie && <Zeile name={t("neu.vertraege.kategorie")} wert={v.kategorie.name} />}
      {k && (
        <Zeile
          name={t(k.jederzeit ? "neu.vertraege.kuendbar" : "neu.vertraege.kuendbarBis")}
          klein={t("neu.vertraege.endetDann", { datum: datum.mitJahr(k.endeDatum) })}
          wert={k.jederzeit ? t("neu.vertraege.jederzeit") : datum.mitJahr(k.kuendigenBis)}
        />
      )}
      {v.ende && <Zeile name={t(v.beendet ? "neu.vertraege.beendetSeit" : "neu.vertraege.laeuftBis")} wert={datum.mitJahr(v.ende)} />}
      {v.inhaber && <Zeile name={t("neu.vertraege.inhaber")} wert={v.inhaber} />}
      {v.nummer && <Zeile name={t("neu.vertraege.nummer")} wert={v.nummer} />}
      {v.notizen && <Zeile name={t("neu.vertraege.notizen")} klein={v.notizen} />}
    </Liste>
  );
}

function Verlauf({ v }: { v: Vertragsblatt }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  // Eine Säule allein vergleicht nichts.
  if (v.verlauf.length < 2) return null;
  const titel = t("neu.vertraege.verlauf", { symbol: geld.symbol });
  const kurz = (iso: string) => (v.rhythmus === "jaehrlich" ? iso.slice(0, 4) : monat.kurz(iso.slice(0, 7)));
  return (
    <Block titel={titel}>
      <Saeulen name={titel} saeulen={v.verlauf.map((z) => ({ id: z.id, kurz: kurz(z.datum), name: monat.mitJahr(z.datum.slice(0, 7)), cent: z.betrag }))} />
    </Block>
  );
}

/** So viele auf einmal; ist eine entschieden, rückt die nächste nach. */
const PASSENDE = 5;

/** Was nach Betrag und Termin dazugehören könnte und noch zu keinem Vertrag gehört. Geholt erst beim Aufklappen. */
function Passende({ id }: { id: string }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => zuordnungsvorschlaege(id, { ab: 0, anzahl: PASSENDE }), id, HAENGT_AN_ALLEM);
  const giltTipp = useNachruecken((stand.wert?.zeilen ?? []).map((z) => z.buchung.id).join(" "));
  return (
    <Geladenes stand={stand} onNochmal={nochmal}>
      {(s) => (
        <Liste leer={t("neu.vertraege.nichtsPassendes")}>
          {s.zeilen.map((z) => (
            <Passend key={z.buchung.id} vertragId={id} buchung={z.buchung} name={z.gegenpartei || z.verwendungszweck || (z.buchung.notiz ?? "")} giltTipp={giltTipp} />
          ))}
        </Liste>
      )}
    </Geladenes>
  );
}

function Passend({ vertragId, buchung, name, giltTipp }: { vertragId: string; buchung: { readonly id: string; readonly datum: string; readonly betrag: number }; name: string; giltTipp: () => boolean }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const benannt = useBuchungsname();
  const { gesperrt, fehler, antworten } = useAntwort();
  const zuordnen = (zu: string | null) => giltTipp() && void antworten(() => vertragZuordnenVonHand(buchung.id, zu));
  return (
    <Zeile
      name={<b>{benannt(name)}</b>}
      klein={datum.mitJahr(buchung.datum)}
      wert={<Betrag cent={buchung.betrag} vorzeichen />}
      aktionen={
        <>
          <Knopfreihe>
            <Knopf gesperrt={gesperrt} onKlick={() => zuordnen(vertragId)}>
              {t("neu.vertraege.gehoertDazu")}
            </Knopf>
            <Knopf zweit gesperrt={gesperrt} onKlick={() => zuordnen(null)}>
              {t("neu.vertraege.zuKeinem")}
            </Knopf>
          </Knopfreihe>
          <Klage fehler={fehler} />
        </>
      }
    />
  );
}
