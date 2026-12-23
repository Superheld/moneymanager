// Übersicht, Details: womit der laufende Monat endet, wenn alles so kommt wie geplant.
//
// Rechts steht das Monatsende, darunter klein, wie viel davon schon gebucht ist und was noch
// erwartet wird. Drei Spalten mit Beträgen passen am Handy nicht nebeneinander.

import { useTranslation } from "react-i18next";
import type { Planungszeile } from "../../../../application";
import { monatsplan } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Betrag } from "../bausteine/Zahlen";
import { heute } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";

/** Dieselben Wörter wie im Block darüber. */
const NAME = {
  einnahmen: "einnahmen",
  vertraege: "fixkosten",
  budgets: "laufend",
  ruecklagen: "abschreibungen",
  vorsorge: "vorsorge",
  ungeplant: "ungeplant",
} as const satisfies Record<Planungszeile["art"], string>;

export function Monatsende() {
  const { t } = useTranslation();
  const datum = useDatum();
  const { stand, nochmal } = useFrisch(() => monatsplan(heute()), "monatsende", HAENGT_AM_GELD);
  const zusammen = (w: Pick<Planungszeile, "gebucht" | "erwartet">) => (
    <>
      {t("neu.uebersicht.gebucht")} <Betrag cent={w.gebucht} />
      {w.erwartet !== 0 && (
        <>
          ,{" "}
          <span className="n-zahl">
            {t("neu.uebersicht.noch")} <Betrag cent={w.erwartet} vorzeichen />
          </span>
        </>
      )}
    </>
  );
  return (
    <Geladenes stand={stand} onNochmal={nochmal}>
      {(p) => (
        <Block titel={t("neu.uebersicht.monatsende", { datum: datum.ohneJahr(p.bis) })}>
          <Liste geplant>
            {p.zeilen
              .filter((z) => z.art === "einnahmen" || z.gebucht !== 0 || z.erwartet !== 0)
              .map((z) => (
                <Zeile
                  key={z.art}
                  name={t(z.mitTilgung ? "neu.uebersicht.vertraegeMitTilgung" : `neu.uebersicht.kosten.${NAME[z.art]}`)}
                  klein={zusammen(z)}
                  wert={<Betrag cent={z.ende} />}
                />
              ))}
            <Zeile stark name={t("neu.uebersicht.uebrigAmEnde")} klein={zusammen(p.uebrig)} wert={<Betrag cent={p.uebrig.ende} />} />
          </Liste>
          <p className="n-leise">{t("neu.uebersicht.monatsendeText")}</p>
        </Block>
      )}
    </Geladenes>
  );
}
