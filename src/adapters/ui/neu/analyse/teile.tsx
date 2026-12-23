// Was der Monat und das Blatt einer Kategorie gleich zeigen: ein Betrag gegen seinen Schnitt.
//
// Der Balken misst am grössten Betrag der Liste, nicht am Schnitt: so sind die Zeilen auch
// untereinander zu vergleichen, und der Strich darin zeigt, wo der Schnitt liegt. Mehr als sonst
// ist keine Warnung, es gibt hier nichts, was überschritten würde.

import { useTranslation } from "react-i18next";
import type { Ausgabenmonat, Ausgabenvergleich, Ausgabenzeile } from "../../../../application";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { BalkenZeile, Liste } from "../bausteine/Liste";
import { Betrag, GrosseZahl } from "../bausteine/Zahlen";
import { useMonat } from "../bausteine/zeit";

type Rahmen = Pick<Ausgabenmonat, "monat" | "laufend" | "vergleich">;

/** „im Schnitt 300 €, 40 € mehr". Im laufenden Monat fehlt „weniger": er ist noch nicht zu Ende. */
export function useSchnittsatz(): (v: Ausgabenvergleich, rahmen: Rahmen) => string | undefined {
  const { t } = useTranslation();
  const geld = useGeld();
  return ({ betrag, schnitt }, { laufend, vergleich }) => {
    if (vergleich === 0) return undefined;
    if (schnitt === 0) return t("neu.analyse.sonstNichts");
    const angaben = { schnitt: geld.formatMitSymbol(schnitt), betrag: geld.formatMitSymbol(betrag > schnitt ? betrag - schnitt : schnitt - betrag) };
    if (betrag > schnitt) return t("neu.analyse.mehr", angaben);
    return t(betrag < schnitt && !laufend ? "neu.analyse.weniger" : "neu.analyse.imSchnitt", angaben);
  };
}

export function useStrichtext(): (rahmen: Rahmen) => string {
  const { t } = useTranslation();
  return ({ vergleich }) => (vergleich > 0 ? t("neu.analyse.strich", { count: vergleich }) : "");
}

export function Ausgabenkopf({ v, rahmen, mitMonat = false }: { v: Ausgabenvergleich; rahmen: Rahmen; /** Wo er nicht schon darüber steht. */ mitMonat?: boolean }) {
  const { t } = useTranslation();
  const monat = useMonat();
  const satz = useSchnittsatz();
  const was = rahmen.laufend ? "bisHeute" : "ausgegeben";
  return <GrosseZahl ueber={t(mitMonat ? `neu.analyse.${was}Im` : `neu.analyse.${was}`, { monat: monat.mitJahr(rahmen.monat) })} wert={<Betrag cent={v.betrag} />} unter={satz(v, rahmen)} />;
}

export function Ausgabenzeilen<Z extends Ausgabenzeile & { readonly direkt?: true }>({
  zeilen,
  rahmen,
  onOeffnen,
}: {
  zeilen: readonly Z[];
  rahmen: Rahmen;
  onOeffnen: (z: { readonly id: string | null; readonly name: string }) => void;
}) {
  const { t } = useTranslation();
  const satz = useSchnittsatz();
  const hoechster = Math.max(1, ...zeilen.map((z) => Math.max(z.betrag, z.schnitt)));
  return (
    <Liste leer={t("neu.analyse.nichtsImMonat")}>
      {zeilen.map((z) => {
        const name = z.direkt ? t("neu.analyse.blatt.direkt") : z.name || t("neu.buchung.ohneKategorie");
        return (
          <BalkenZeile
            key={z.kategorieId ?? ""}
            name={name}
            // Kam mehr zurück, als ausgegeben wurde, sagt es das Wort und nicht nur ein Minus.
            wert={<Betrag cent={z.betrag < 0 ? -z.betrag : z.betrag} />}
            wertZusatz={z.betrag < 0 ? t("neu.analyse.zurueck") : undefined}
            anteil={z.betrag / hoechster}
            marke={rahmen.vergleich > 0 ? z.schnitt / hoechster : undefined}
            klein={satz(z, rahmen)}
            onKlick={z.direkt ? undefined : () => onOeffnen({ id: z.kategorieId, name })}
          />
        );
      })}
    </Liste>
  );
}
