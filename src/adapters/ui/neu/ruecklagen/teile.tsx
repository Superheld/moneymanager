// Was mehrere Seiten der Rücklagen gleich zeigen.

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Ruecklagenformular, Ruecklagenposten, Ruecklagenverlaufsmonat } from "../../../../application";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { Wahlfeld } from "../bausteine/Formular";
import { Betrag } from "../bausteine/Zahlen";
import { useMonat } from "../bausteine/zeit";

/** Was da ist, oder wie weit sie im Minus steht; das Wort dahinter sagt, was gemeint ist. */
export function Standwert({ r }: { r: Pick<Ruecklagenposten, "stand" | "imMinus"> }) {
  return r.imMinus > 0 ? (
    <span className="n-falsch">
      <Betrag cent={r.imMinus} />
    </span>
  ) : (
    <Betrag cent={r.stand} />
  );
}

/** „es fehlen 600,00 €, geschafft im April 2027", oder dass das Ziel erreicht ist. */
export function useZielwort(): (r: Ruecklagenposten) => string | undefined {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  return ({ ziel }) => {
    if (!ziel) return undefined;
    if (!ziel.erreichtIm) return t("neu.ruecklagen.erreicht");
    return `${t("neu.ruecklagen.fehlen", { betrag: geld.formatMitSymbol(ziel.fehlt) })}, ${t("neu.ruecklagen.geschafftIm", { monat: monat.mitJahr(ziel.erreichtIm) })}`;
  };
}

/** Der Stand ist kleiner als das Zurückgelegte, sobald etwas ausgegeben ist; das gehört dann dazu. */
export function useAusgegeben(): (r: Ruecklagenposten) => string | undefined {
  const { t } = useTranslation();
  const geld = useGeld();
  return (r) => (r.ausgegeben > 0 ? t("neu.ruecklagen.schonAusgegeben", { betrag: geld.formatMitSymbol(r.ausgegeben) }) : undefined);
}

export const alsSatz = (teile: readonly (string | false | 0 | null | undefined)[]) => teile.filter(Boolean).join(", ");

/** Was in einem Monat dazukam und herausging: „100,00 € dazu, 45,00 € ausgegeben". */
export function useBewegung(): (m: Omit<Ruecklagenverlaufsmonat, "monat" | "danach">) => string {
  const { t } = useTranslation();
  const geld = useGeld();
  const wort = (schluessel: string, cent: number) => t(`neu.ruecklagen.blatt.${schluessel}`, { betrag: geld.formatMitSymbol(cent) });
  return (m) =>
    alsSatz([
      m.schonDa && wort("schonDa", m.schonDa),
      wort("dazu", m.dazu),
      m.ausgegeben > 0 ? wort("ausgegeben", m.ausgegeben) : m.ausgegeben < 0 && wort("kamZurueck", -m.ausgegeben),
      m.abgeschlossen && wort(m.abgeschlossen > 0 ? "abgeschlossen" : "abgeschlossenMinus", Math.abs(m.abgeschlossen)),
    ]);
}

/** Wo das Geld liegt; auf keinem Konto (leer) geht auch. */
export function Kontofeld({ wert, konten, onAendern }: { wert: string; konten: Ruecklagenformular["konten"]; onAendern: (id: string) => void }) {
  const { t } = useTranslation();
  return (
    <Wahlfeld
      name={t("neu.ruecklagen.konto")}
      wert={wert}
      onAendern={onAendern}
      optionen={[...konten.map((k) => ({ wert: k.id, text: k.name })), { wert: "", text: t("neu.ruecklagen.keinKonto") }]}
    />
  );
}

/** So lange nach dem letzten Buchstaben wird gesucht: jede Frage geht über die Leitung. */
const PAUSE_MS = 250;

/** Der Suchtext, sobald das Tippen eine Weile ruht. */
export function useGefragt(suche: string): string {
  const [gefragt, setGefragt] = useState("");
  useEffect(() => {
    const uhr = setTimeout(() => setGefragt(suche.trim()), PAUSE_MS);
    return () => clearTimeout(uhr);
  }, [suche]);
  return gefragt;
}
