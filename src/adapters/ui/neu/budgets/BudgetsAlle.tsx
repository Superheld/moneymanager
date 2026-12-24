// Budgets, Alle: jedes Budget beider Arten mit Betrag, Beginn und Konto, auch eines, das erst
// beginnt; geändert wird es auf seinem Blatt.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Budgetkurz } from "../../../../application";
import { budgetliste } from "../../../dienstzugang";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Betrag } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { BudgetBlatt, type BudgetAngabe } from "./BudgetBlatt";

export function BudgetsAlle() {
  const { t } = useTranslation();
  const [offen, setOffen] = useState<BudgetAngabe | null>(null);
  const { stand, nochmal } = useFrisch(() => budgetliste(heute()), "alle", HAENGT_AM_GELD);
  const block = (titel: string, budgets: readonly Budgetkurz[]) =>
    budgets.length > 0 && (
      <Block titel={titel}>
        <Liste>
          {budgets.map((b) => (
            <Budgetzeile key={b.id} b={b} onKlick={() => setOffen(b)} />
          ))}
        </Liste>
      </Block>
    );
  return (
    <>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(l) =>
          l.monatlich.length + l.sammelnd.length === 0 ? (
            <Leer titel={t("neu.budgets.leer")}>{t("neu.budgets.leerText")}</Leer>
          ) : (
            <>
              {block(t("neu.budgets.monatlich"), l.monatlich)}
              {block(t("neu.budgets.uebertrag"), l.sammelnd)}
            </>
          )
        }
      </Geladenes>
      {offen && <BudgetBlatt budget={offen} onSchliessen={() => setOffen(null)} />}
    </>
  );
}

function Budgetzeile({ b, onKlick }: { b: Budgetkurz; onKlick: () => void }) {
  const { t } = useTranslation();
  const monat = useMonat();
  const seit = t(b.kommt ? "neu.budgets.beginnt" : "neu.budgets.seit", { monat: monat.mitJahr(b.beginn) });
  return (
    <Zeile
      name={b.name}
      tiefe={b.tiefe}
      klein={`${seit}, ${b.konto ?? t("neu.budgets.ohneKonto")}`}
      wert={<Betrag cent={b.betrag} />}
      wertKlein={t("neu.budgets.proMonat")}
      onKlick={onKlick}
    />
  );
}
