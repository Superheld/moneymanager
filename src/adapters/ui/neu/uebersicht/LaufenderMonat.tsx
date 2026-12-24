// Übersicht, Details: der laufende Monat bis heute, und womit er endet, wenn alles so kommt wie
// geplant. Beide Blöcke lesen dieselbe Antwort: was oben steht, ist unten „gebucht".
//
// Im zweiten steht rechts das Monatsende, darunter klein, wie viel davon schon gebucht ist und was noch
// erwartet wird. Drei Spalten mit Beträgen passen am Handy nicht nebeneinander.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Monatsplanung, Planungszeile } from "../../../../application";
import { monatsplan } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Betrag } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";
import { VertragsmonatBlatt } from "../vertraege/Vertragsmonat";

const NAME = {
  einnahmen: "einnahmen",
  vertraege: "fixkosten",
  budgets: "laufend",
  ruecklagen: "abschreibungen",
  vorsorge: "vorsorge",
  ungeplant: "ungeplant",
} as const satisfies Record<Planungszeile["art"], string>;

function useName() {
  const { t } = useTranslation();
  return (z: Planungszeile) => t(z.mitTilgung ? "neu.uebersicht.vertraegeMitTilgung" : `neu.uebersicht.kosten.${NAME[z.art]}`);
}

export function LaufenderMonat() {
  const { stand, nochmal } = useFrisch(() => monatsplan(heute()), "monatsende", HAENGT_AM_GELD);
  return (
    <Geladenes stand={stand} onNochmal={nochmal}>
      {(p) => (
        <>
          <BisHeute p={p} />
          <Monatsende p={p} />
        </>
      )}
    </Geladenes>
  );
}

function BisHeute({ p }: { p: Monatsplanung }) {
  const { t } = useTranslation();
  const monat = useMonat();
  const name = useName();
  return (
    <Block titel={t("neu.uebersicht.bisHeute", { monat: monat.name(p.bis.slice(0, 7)) })}>
      <Liste>
        {p.zeilen
          .filter((z) => z.art === "einnahmen" || z.gebucht !== 0)
          .map((z) => (
            <Zeile key={z.art} name={name(z)} wert={<Betrag cent={z.gebucht} />} />
          ))}
        <Zeile stark name={t("neu.uebersicht.uebrig")} wert={<Betrag cent={p.uebrig.gebucht} />} />
      </Liste>
      <p className="n-leise">{t("neu.uebersicht.bisHeuteText")}</p>
    </Block>
  );
}

function Monatsende({ p }: { p: Monatsplanung }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const name = useName();
  const [vertraege, setVertraege] = useState(false);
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
    <Block titel={t("neu.uebersicht.monatsende", { datum: datum.ohneJahr(p.bis) })}>
      <Liste geplant>
        {p.zeilen
          .filter((z) => z.art === "einnahmen" || z.gebucht !== 0 || z.erwartet !== 0)
          .map((z) => (
            // Hinter den Verträgen steht, welche schon abgingen und welche noch kommen.
            <Zeile key={z.art} name={name(z)} klein={zusammen(z)} wert={<Betrag cent={z.ende} />} {...(z.art === "vertraege" ? { onKlick: () => setVertraege(true) } : {})} />
          ))}
        <Zeile stark name={t("neu.uebersicht.uebrigAmEnde")} klein={zusammen(p.uebrig)} wert={<Betrag cent={p.uebrig.ende} />} />
      </Liste>
      <p className="n-leise">{t("neu.uebersicht.monatsendeText")}</p>
      {vertraege && <VertragsmonatBlatt onSchliessen={() => setVertraege(false)} />}
    </Block>
  );
}
