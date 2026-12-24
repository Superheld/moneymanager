// Was in einem Monat weder ein Vertrag noch ein Budget noch eine Rücklage trug, je Kategorie bis zur
// einzelnen Buchung, und von dort ein neues Budget für diese Kategorie.
//
// Es steht bei den Ausgaben und nicht bei den Budgets: es ist ein Teil derselben Ausgaben desselben
// Monats. Zugeklappt, weil die Seite die Frage „wohin ging es" auch ohne beantwortet.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AUSGABENSEITE_HOECHSTENS, betrifft, type Kurzzeile, type OhneBudgetBlatt } from "../../../../application";
import { ohneBudget, ohneBudgetBlatt } from "../../../dienstzugang";
import { useAenderung } from "../../bausteine/aenderungen";
import { useSeitenweise } from "../../bausteine/useSeitenweise";
import { Aufklapper } from "../bausteine/Bedienung";
import { Blatt } from "../bausteine/Blatt";
import { BuchungBlatt, type Buchungswahl } from "../bausteine/BuchungBlatt";
import { Buchungszeile } from "../bausteine/Buchungszeile";
import { HAENGT_AM_GELD, HAENGT_AN_ALLEM, inSeiten, useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { WeitereZeilen } from "../bausteine/WeitereZeilen";
import { Betrag, GrosseZahl } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Fehlgeschlagen, Geladenes, Laedt } from "../bausteine/Zustaende";
import { BudgetNeu } from "../budgets/BudgetNeu";
import type { Kategorieangabe } from "./KategorieBlatt";

export function OhneBudget({ monat }: { monat: string }) {
  const { t } = useTranslation();
  const [offen, setOffen] = useState<Kategorieangabe | null>(null);
  return (
    <>
      <Aufklapper text={t("neu.analyse.ohneBudget.titel")}>
        <Kategorien monat={monat} onOeffnen={setOffen} />
      </Aufklapper>
      {offen && <KategorieOhneBudget kategorie={offen} monat={monat} onSchliessen={() => setOffen(null)} />}
    </>
  );
}

/** Erst gezeichnet und geholt, wenn jemand aufklappt. */
function Kategorien({ monat, onOeffnen }: { monat: string; onOeffnen: (k: Kategorieangabe) => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => ohneBudget(monat, heute()), monat, HAENGT_AM_GELD);
  return (
    <Geladenes stand={stand} onNochmal={nochmal}>
      {(o) => (
        <>
          <p className="n-leise">{t("neu.analyse.ohneBudget.text")}</p>
          <Liste leer={t("neu.analyse.ohneBudget.leer")}>
            {o.zeilen.map((z) => {
              const name = z.name || t("neu.buchung.ohneKategorie");
              return (
                <Zeile
                  key={z.kategorieId ?? ""}
                  name={name}
                  klein={z.wartet && t("neu.analyse.ohneBudget.wartet")}
                  wert={<Betrag cent={z.betrag} />}
                  onKlick={() => onOeffnen({ id: z.kategorieId, name })}
                />
              );
            })}
            {o.zeilen.length > 1 && <Zeile stark name={t("neu.analyse.ohneBudget.zusammen")} wert={<Betrag cent={o.betrag} />} />}
          </Liste>
        </>
      )}
    </Geladenes>
  );
}

interface Seite {
  readonly treffer: number;
  readonly zeilen: readonly Kurzzeile[];
  /** `null` heisst „gibt es nicht mehr" und ist eine Antwort, kein Fehler. */
  readonly blatt: OhneBudgetBlatt | null;
}

function KategorieOhneBudget({ kategorie, monat, onSchliessen }: { kategorie: Kategorieangabe; monat: string; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const monatsname = useMonat();
  const holen = async (seite: { ab: number; anzahl: number }): Promise<Seite> => {
    const blatt = await ohneBudgetBlatt(kategorie.id, monat, seite, heute());
    return { treffer: blatt?.treffer ?? 0, zeilen: blatt?.zeilen ?? [], blatt };
  };
  const stelle = `${kategorie.id ?? ""} ${monat}`;
  const liste = useSeitenweise<Kurzzeile, Seite>((seite) => inSeiten(holen, seite, AUSGABENSEITE_HOECHSTENS), {
    schluessel: stelle,
    filter: [],
    anzahl: AUSGABENSEITE_HOECHSTENS,
    zeilenId: (z) => z.id,
  });
  useAenderung((m) => {
    if (betrifft(m, HAENGT_AN_ALLEM)) void liste.neuLaden();
  });
  const [buchung, setBuchung] = useState<Buchungswahl | null>(null);
  const [neu, setNeu] = useState(false);
  const s = liste.stand;
  const b = s?.blatt;
  return (
    <Blatt titel={b?.name || kategorie.name} stelle={stelle} onSchliessen={onSchliessen}>
      {!s ? (
        liste.laedt ? (
          <Laedt />
        ) : (
          <Fehlgeschlagen onNochmal={() => void liste.neuLaden()} />
        )
      ) : !b ? (
        <p>{t("neu.analyse.blatt.weg")}</p>
      ) : (
        <>
          <GrosseZahl
            ueber={t("neu.analyse.ohneBudget.im", { monat: monatsname.mitJahr(monat) })}
            wert={<Betrag cent={b.betrag} />}
            unter={b.wartet ? t("neu.analyse.ohneBudget.wartet") : undefined}
          />
          {b.budgetMoeglich && <Knopf onKlick={() => setNeu(true)}>{t("neu.budgets.neu")}</Knopf>}
          <Block titel={t("neu.analyse.blatt.buchungen", { monat: monatsname.mitJahr(monat) })}>
            <Liste leer={t("neu.analyse.blatt.keineBuchungen")}>
              {s.zeilen.map((z) => (
                <Buchungszeile key={z.id} zeile={z} onKlick={() => setBuchung({ id: z.id, name: z.name })} />
              ))}
            </Liste>
            <WeitereZeilen geladen={s.zeilen.length} treffer={s.treffer} laedt={liste.laedt} onLaden={liste.weitereLaden} />
          </Block>
        </>
      )}
      {neu && kategorie.id && <BudgetNeu kategorieId={kategorie.id} onSchliessen={() => setNeu(false)} />}
      {buchung && <BuchungBlatt buchung={buchung} onSchliessen={() => setBuchung(null)} />}
    </Blatt>
  );
}
