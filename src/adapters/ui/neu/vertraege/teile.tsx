// Was mehrere Seiten der Verträge gleich zeigen, und „Zu erledigen" mit ihnen.

import { useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Kuendigungsaufgabe, Vertragsposten, Zahlungsart } from "../../../../application";
import { vertragBehalten } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { useNachruecken } from "../bausteine/Abhakliste";
import { Knopf, Knopfreihe } from "../bausteine/Knopf";
import { Liste, Zeile } from "../bausteine/Liste";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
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

export function Kuendigungsliste({ kuendigungen, onAnsehen }: { kuendigungen: readonly Kuendigungsaufgabe[]; onAnsehen: (v: VertragAngabe) => void }) {
  // Nach „Behalten" rückt der nächste an dieselbe Stelle.
  const giltTipp = useNachruecken(kuendigungen.map((k) => k.vertragId).join(" "));
  return (
    <Liste>
      {kuendigungen.map((k) => (
        <Kuendigungszeile key={k.vertragId} k={k} giltTipp={giltTipp} onAnsehen={() => onAnsehen({ id: k.vertragId, name: k.name })} />
      ))}
    </Liste>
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

function Kuendigungszeile({ k, giltTipp, onAnsehen }: { k: Kuendigungsaufgabe; giltTipp: () => boolean; onAnsehen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const { gesperrt, fehler, antworten } = useAntwort();
  return (
    <Zeile
      name={<b>{k.name}</b>}
      klein={t("neu.aufgaben.kuendigen")}
      wert={k.jederzeit ? t("neu.vertraege.jederzeit") : t("neu.aufgaben.bis", { datum: datum.mitJahr(k.kuendigenBis) })}
      aktionen={
        <>
          <Knopfreihe>
            <Knopf amOrt gesperrt={gesperrt} onKlick={() => giltTipp() && void antworten(() => vertragBehalten(k.vertragId, k.endeDatum))}>
              ✓ {t("neu.vertraege.behalten")}
            </Knopf>
            <Knopf zweit onKlick={() => giltTipp() && onAnsehen()}>
              {t("neu.ansehen")}
            </Knopf>
          </Knopfreihe>
          <Klage fehler={fehler} />
        </>
      }
    />
  );
}
