// Was mehrere Seiten der Verträge gleich zeigen.

import { useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Vertragsposten, Zahlungsart } from "../../../../application";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Zeile } from "../bausteine/Liste";
import { useSchreiben } from "../bausteine/Schreiben";
import { Betrag } from "../bausteine/Zahlen";
import { heute } from "../bausteine/zeit";

/** Welcher Vertrag; der Name steht schon da, bevor er geladen ist. */
export interface VertragAngabe {
  readonly id: string;
  readonly name: string;
}

export type Turnus = NonNullable<Vertragsposten["rhythmus"]>;

/** Ein Tag; das Jahr steht dabei, sobald es nicht das laufende ist. */
export function useTag(): (iso: string) => string {
  const datum = useDatum();
  return (iso) => (iso.slice(0, 4) === heute().slice(0, 4) ? datum.ohneJahr(iso) : datum.mitJahr(iso));
}

/** Wann eine Zahlung noch kommt: erwartet, überfällig, oder von der Bank schon vorgemerkt. */
export function useWann(): (z: { readonly datum: string; readonly ueberfaelligSeit?: string; readonly vorgemerkt?: true }) => string {
  const { t } = useTranslation();
  const tag = useTag();
  return (z) =>
    z.ueberfaelligSeit ? t("neu.vertraege.ueberfaellig", { datum: tag(z.ueberfaelligSeit) }) : t(z.vorgemerkt ? "neu.vertraege.vorgemerkt" : "neu.vertraege.erwartet", { datum: tag(z.datum) });
}

/** „vom Konto …", „auf das Konto …", oder beides bei einer Umbuchung. */
export function useKontosatz(): (art: Zahlungsart, konto?: string, nach?: string) => string | undefined {
  const { t } = useTranslation();
  return (art, konto, nach) => {
    if (konto === undefined) return undefined;
    if (art === "umbuchung" && nach !== undefined) return t("neu.uebersicht.vonNach", { von: konto, nach });
    return t(art === "einnahme" ? "neu.vertraege.aufKonto" : "neu.vertraege.vomKonto", { konto });
  };
}

/** Eine Zahlung in einer Liste von Ausgaben: ohne Vorzeichen, nur eine Erstattung trägt ihr Plus. */
export function Postenzeile({ p, dazu, onKlick }: { p: Vertragsposten; /** Was klein noch dahinter steht. */ dazu?: string; onKlick: () => void }) {
  const { t } = useTranslation();
  const tag = useTag();
  const wann = useWann();
  return (
    <Zeile
      name={p.name}
      klein={[p.offen ? wann(p) : t("neu.vertraege.am", { datum: tag(p.datum) }), dazu].filter(Boolean).join(", ")}
      wert={<Betrag cent={Math.abs(p.kosten)} vorzeichen={p.kosten < 0} />}
      wertKlein={p.kosten < 0 ? t("neu.vertraege.zurueck") : p.rhythmus && t(`neu.vertraege.turnus.${p.rhythmus}`)}
      onKlick={onKlick}
    />
  );
}

/**
 * Eine Antwort, nach der die Frage verschwindet. Geschrieben steht sie noch da, bis die Liste
 * neu geholt ist; so lange gilt kein weiterer Tipp, sonst antwortete ein Doppeltipp zweimal.
 */
export function useAntwort(): { gesperrt: boolean; fehler: string | null; antworten: (tun: () => Promise<unknown>) => Promise<void> } {
  const { laeuft, fehler, schreiben } = useSchreiben();
  const beantwortet = useRef(false);
  return {
    gesperrt: laeuft,
    fehler,
    antworten: async (tun) => {
      if (!beantwortet.current && (await schreiben(tun))) beantwortet.current = true;
    },
  };
}
