// Budgets, Details: ein Monat zum Blättern, die beiden Arten getrennt, darunter alle monatlichen
// zusammen über sechs Monate. Die letzte Säule ist der gezeigte Monat und damit die Summe der
// Liste darüber.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Budgetdetails, Monatsbudget, Sammelbudget } from "../../../../application";
import { budgetdetails } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { Blaettern } from "../bausteine/Bedienung";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { BalkenZeile, Block, Liste, Zeile } from "../bausteine/Liste";
import { Saeulen } from "../bausteine/Saeulen";
import { Betrag } from "../bausteine/Zahlen";
import { heute, monatVersetzt, useMonat } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { BudgetBlatt, type BudgetAngabe } from "./BudgetBlatt";
import { Sammelwert, useAusgegeben } from "./teile";

export function BudgetsDetails() {
  const { t } = useTranslation();
  const name = useMonat();
  const [monat, setMonat] = useState(() => heute().slice(0, 7));
  const { stand, nochmal } = useFrisch(() => budgetdetails(monat, heute()), monat, HAENGT_AM_GELD);
  const [offen, setOffen] = useState<BudgetAngabe | null>(null);
  const d = stand.wert;
  // Vor dem ersten Budget gibt es nichts zu blättern und nichts zu zeigen.
  if (d && !d.davor && !d.danach && d.monatlich.length + d.sammelnd.length === 0) return <Leer titel={t("neu.budgets.leer")}>{t("neu.budgets.leerText")}</Leer>;
  return (
    <>
      <Blaettern
        text={name.mitJahr(monat)}
        onZurueck={!d || d.davor ? () => setMonat(monatVersetzt(monat, -1)) : undefined}
        onWeiter={monat < heute().slice(0, 7) ? () => setMonat(monatVersetzt(monat, 1)) : undefined}
      />
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(x) => <Monat d={x} onOeffnen={setOffen} />}
      </Geladenes>
      {offen && <BudgetBlatt budget={offen} onSchliessen={() => setOffen(null)} />}
    </>
  );
}

function Monat({ d, onOeffnen }: { d: Budgetdetails; onOeffnen: (b: BudgetAngabe) => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const zusammen = t("neu.budgets.zusammen", { symbol: geld.symbol });
  return (
    <>
      {d.monatlich.length > 0 && (
        <Block titel={t("neu.budgets.monatlich")}>
          <Liste>
            {d.monatlich.map((b) => (
              <Monatszeile key={b.id} b={b} onKlick={() => onOeffnen(b)} />
            ))}
          </Liste>
        </Block>
      )}
      {d.sammelnd.length > 0 && (
        <Block titel={t("neu.budgets.uebertrag")}>
          <Liste>
            {d.sammelnd.map((b) => (
              <Sammelzeile key={b.id} b={b} onKlick={() => onOeffnen(b)} />
            ))}
          </Liste>
        </Block>
      )}
      {d.zusammen.length > 0 && (
        <Block titel={zusammen}>
          <Saeulen
            name={zusammen}
            saeulen={d.zusammen.map((m) => ({ id: m.monat, kurz: monat.kurz(m.monat), name: monat.mitJahr(m.monat), cent: m.verbraucht, ueber: m.verbraucht > m.betrag }))}
          />
        </Block>
      )}
    </>
  );
}

function Monatszeile({ b, onKlick }: { b: Monatsbudget; onKlick: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const ueber = b.verbraucht > b.betrag;
  const betrag = geld.formatMitSymbol(b.betrag);
  return (
    <BalkenZeile
      name={b.name}
      tiefe={b.tiefe}
      wert={<Betrag cent={b.verbraucht} />}
      ueber={ueber}
      anteil={b.verbraucht / b.betrag}
      klein={ueber ? t("neu.budgets.vonDrueber", { betrag, ueber: geld.formatMitSymbol(b.verbraucht - b.betrag) }) : t("neu.budgets.von", { betrag })}
      onKlick={onKlick}
    />
  );
}

function Sammelzeile({ b, onKlick }: { b: Sammelbudget; onKlick: () => void }) {
  const { t } = useTranslation();
  const ausgegeben = useAusgegeben();
  return <Zeile name={b.name} klein={ausgegeben(b.ausgegeben)} wert={<Sammelwert b={b} />} wertKlein={t(b.imMinus > 0 ? "neu.budgets.imMinus" : "neu.budgets.angespart")} onKlick={onKlick} />;
}
