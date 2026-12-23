// Buchungen, bei denen offen ist, aus welcher Rücklage sie bezahlt sind: an ihrer Kategorie
// hängen mehrere. Ein Tipp entscheidet; bis dahin zählen sie als ungeplant.
//
// Vorgewählt ist nichts. Eine Vorwahl sähe aus wie eine Entscheidung, die niemand getroffen hat.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Wartende } from "../../../../application";
import { ruecklageZuordnen } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { useNachruecken } from "../bausteine/Abhakliste";
import { Wahlknoepfe } from "../bausteine/Bedienung";
import { useBuchungsname } from "../bausteine/Buchungszeile";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { Betrag } from "../bausteine/Zahlen";

/** Steht für „ausdrücklich keine Rücklage"; keine Kennung kann so heissen. */
const KEINE = "\u0000keine";

export function WartendeBuchungen({ wartend, mitTitel = false }: { wartend: Wartende; /** Wo sie nicht allein stehen. */ mitTitel?: boolean }) {
  const { t } = useTranslation();
  const { treffer, zeilen } = wartend;
  // Eine Buchung kann mit zwei Teilen warten.
  const kennung = (z: Wartende["zeilen"][number]) => `${z.buchungId} ${z.kategorieId}`;
  const giltTipp = useNachruecken(zeilen.map(kennung).join(" "));
  if (treffer === 0) return null;
  return (
    <Block titel={mitTitel && t("neu.ruecklagen.wartend.titel", { count: treffer })}>
      <Liste>
        {zeilen.map((z) => (
          <Wartet key={kennung(z)} z={z} giltTipp={giltTipp} />
        ))}
      </Liste>
      {treffer > zeilen.length && <p className="n-leise">{t("neu.abhaken.rest", { count: treffer - zeilen.length })}</p>}
    </Block>
  );
}

function Wartet({ z, giltTipp }: { z: Wartende["zeilen"][number]; giltTipp: () => boolean }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const name = useBuchungsname();
  const { laeuft, fehler, schreiben } = useSchreiben();
  const [gewaehlt, setGewaehlt] = useState("");
  const waehlen = async (wahl: string) => {
    if (!giltTipp()) return;
    if (await schreiben(() => ruecklageZuordnen({ istbuchungId: z.buchungId, kategorieId: z.kategorieId, ruecklageId: wahl === KEINE ? null : wahl }))) setGewaehlt(wahl);
  };
  return (
    <Zeile
      name={<b>{name(z.name)}</b>}
      klein={`${datum.mitJahr(z.datum)} ${z.kategorieName ?? ""}`}
      wert={<Betrag cent={z.betrag} vorzeichen />}
      aktionen={
        <>
          <Wahlknoepfe
            name={t("neu.ruecklagen.wartend.frage", { name: name(z.name) })}
            wert={gewaehlt}
            // Geschrieben, aber noch zu sehen, bis die Liste neu da ist.
            gesperrt={laeuft || gewaehlt !== ""}
            onWahl={(w: string) => void waehlen(w)}
            optionen={[...z.ruecklagen.map((r) => ({ wert: r.id, text: r.bezeichnung })), { wert: KEINE, text: t("neu.ruecklagen.wartend.keine") }]}
          />
          <Klage fehler={fehler} />
        </>
      }
    />
  );
}
