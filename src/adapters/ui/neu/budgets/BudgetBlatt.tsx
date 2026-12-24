// Das Blatt eines Budgets: was noch da ist, die Buchungen dieses Monats (die nicht angesehenen
// zum Abhaken) und wie es in den Monaten davor war. Der Stift ändert es.
//
// Zu öffnen aus den Budgets, der Übersicht und dem Blatt einer Buchung; jenes kennt diese Datei
// nicht, der Rahmen reicht sie ihm (`bausteine/rahmenKontext.ts`).

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { betrifft, BUDGETSEITE_HOECHSTENS, type Budgetblatt, type Kurzzeile } from "../../../../application";
import { budgetblatt } from "../../../dienstzugang";
import { useAenderung } from "../../bausteine/aenderungen";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { useSeitenweise } from "../../bausteine/useSeitenweise";
import { Abhakliste } from "../bausteine/Abhakliste";
import { Blatt } from "../bausteine/Blatt";
import { BuchungBlatt, type Buchungswahl } from "../bausteine/BuchungBlatt";
import { Buchungszeile } from "../bausteine/Buchungszeile";
import { HAENGT_AN_ALLEM, inSeiten } from "../bausteine/frisch";
import { Balken, Block, Liste, Zeile } from "../bausteine/Liste";
import { Saeulen } from "../bausteine/Saeulen";
import { WeitereZeilen } from "../bausteine/WeitereZeilen";
import { Betrag, GrosseZahl } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Fehlgeschlagen, Laedt } from "../bausteine/Zustaende";
import { BudgetAendern } from "./BudgetAendern";
import { useAusgegeben } from "./teile";

/** Welches Budget; der Name steht schon da, bevor es geladen ist. */
export interface BudgetAngabe {
  readonly id: string;
  readonly name: string;
}

/** Das Blatt als Liste, die seitenweise wächst: geblättert wird in den übrigen Buchungen. */
interface Seite {
  readonly treffer: number;
  readonly zeilen: readonly Kurzzeile[];
  /** `null` heisst „gibt es nicht mehr" und ist eine Antwort, kein Fehler. */
  readonly blatt: Budgetblatt | null;
}

export function BudgetBlatt({ budget, onSchliessen }: { budget: BudgetAngabe; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const holen = async (seite: { ab: number; anzahl: number }): Promise<Seite> => {
    const blatt = await budgetblatt(budget.id, seite, heute());
    return { treffer: blatt?.uebrige.treffer ?? 0, zeilen: blatt?.uebrige.zeilen ?? [], blatt };
  };
  const liste = useSeitenweise<Kurzzeile, Seite>((seite) => inSeiten(holen, seite, BUDGETSEITE_HOECHSTENS), {
    schluessel: budget.id,
    filter: [],
    anzahl: BUDGETSEITE_HOECHSTENS,
    zeilenId: (z) => z.id,
  });
  useAenderung((m) => {
    if (betrifft(m, HAENGT_AN_ALLEM)) void liste.neuLaden();
  });
  const [buchung, setBuchung] = useState<Buchungswahl | null>(null);
  const [aendern, setAendern] = useState(false);
  const s = liste.stand;
  const b = s?.blatt;
  return (
    <Blatt titel={b?.name ?? budget.name} stelle={budget.id} onSchliessen={onSchliessen} onBearbeiten={b ? () => setAendern(true) : undefined}>
      {!s ? (
        liste.laedt ? (
          <Laedt />
        ) : (
          <Fehlgeschlagen onNochmal={() => void liste.neuLaden()} />
        )
      ) : !b ? (
        <p>{t("neu.budgets.weg")}</p>
      ) : (
        <>
          <Kopf b={b} />
          {!b.kontoId && (
            <Liste>
              <Zeile name={t("neu.budgets.konto")} klein={t("neu.budgets.keinKontoText")} wert={t("neu.budgets.keinKonto")} />
            </Liste>
          )}
          <Buchungen b={b} zeilen={s.zeilen} onOeffnen={setBuchung} />
          <WeitereZeilen geladen={s.zeilen.length} treffer={s.treffer} laedt={liste.laedt} onLaden={liste.weitereLaden} />
          {b.art === "monatlich" ? <Verbraucht b={b} /> : <Angesammelt b={b} />}
        </>
      )}
      {buchung && <BuchungBlatt buchung={buchung} ausBudget={budget.id} onSchliessen={() => setBuchung(null)} />}
      {aendern && b && <BudgetAendern b={b} onSchliessen={() => setAendern(false)} onEntfernt={onSchliessen} />}
    </Blatt>
  );
}

function Kopf({ b }: { b: Budgetblatt }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const sammelt = b.art === "uebertrag";
  const nochNicht = b.beginn > heute().slice(0, 7);
  const angaben = { betrag: geld.formatMitSymbol(b.betrag), verbraucht: geld.formatMitSymbol(b.verbraucht), monat: monat.mitJahr(b.beginn) };
  const satz = sammelt ? (b.ueber > 0 ? "imMinus" : "angespart") : b.ueber > 0 ? "drueber" : "offen";
  return (
    <>
      <GrosseZahl wert={<Betrag cent={nochNicht ? b.betrag : b.ueber > 0 ? b.ueber : b.offen} />} unter={t(nochNicht ? "neu.budgets.blatt.beginnt" : `neu.budgets.blatt.${satz}`, angaben)} />
      {!sammelt && !nochNicht && <Balken name={t("neu.budgets.blatt.balken")} anteil={b.verbraucht / b.betrag} ueber={b.ueber > 0} />}
      {b.ohne.length > 0 && <p className="n-leise">{t("neu.budgets.blatt.ohne", { namen: b.ohne.join(", ") })}</p>}
    </>
  );
}

function Buchungen({ b, zeilen, onOeffnen }: { b: Budgetblatt; zeilen: readonly Kurzzeile[]; onOeffnen: (z: Buchungswahl) => void }) {
  const { t } = useTranslation();
  const monat = useMonat();
  const oeffnen = (z: Kurzzeile) => onOeffnen({ id: z.id, name: z.name });
  return (
    <>
      {b.ansehen.treffer > 0 && (
        <Block titel={t("neu.budgets.blatt.ansehen", { count: b.ansehen.treffer })}>
          <Abhakliste zeilen={b.ansehen.zeilen} treffer={b.ansehen.treffer} onAnsehen={oeffnen} />
        </Block>
      )}
      {(zeilen.length > 0 || b.ansehen.treffer === 0) && (
        <Block titel={t("neu.budgets.blatt.buchungen", { monat: monat.name(heute().slice(0, 7)) })}>
          <Liste leer={t("neu.budgets.blatt.keineBuchungen")}>
            {zeilen.map((z) => (
              <Buchungszeile key={z.id} zeile={z} onKlick={() => oeffnen(z)} />
            ))}
          </Liste>
        </Block>
      )}
    </>
  );
}

function Verbraucht({ b }: { b: Budgetblatt }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const titel = t("neu.budgets.blatt.verlauf", { symbol: geld.symbol });
  return (
    <Block titel={titel}>
      <Saeulen
        name={titel}
        saeulen={b.verlauf.map((m) => ({ id: m.monat, kurz: monat.kurz(m.monat), name: monat.mitJahr(m.monat), cent: m.ausgegeben, ueber: !m.ohnePlan && m.danach < 0 }))}
      />
    </Block>
  );
}

function Angesammelt({ b }: { b: Budgetblatt }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const ausgegeben = useAusgegeben();
  // Ein Monat, in dem es noch jeden Monat neu begann, hat hierzu nichts beigetragen.
  const monate = b.verlauf.filter((m) => m.art === "uebertrag");
  if (monate.length === 0) return null;
  return (
    <Block titel={t("neu.budgets.blatt.zustande")}>
      <Liste>
        {monate.reverse().map((m) => (
          <Zeile
            key={m.monat}
            name={monat.mitJahr(m.monat)}
            klein={`${m.schonDa ? `${t("neu.budgets.blatt.schonDa", { betrag: geld.formatMitSymbol(m.schonDa) })}, ` : ""}${t("neu.budgets.blatt.dazu", { betrag: geld.formatMitSymbol(m.dazu) })}, ${ausgegeben(m.ausgegeben)}`}
            wert={m.danach < 0 ? <span className="n-falsch"><Betrag cent={m.danach} /></span> : <Betrag cent={m.danach} />}
          />
        ))}
      </Liste>
    </Block>
  );
}
