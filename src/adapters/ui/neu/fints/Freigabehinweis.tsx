// „Freigabe nötig": der Server wollte nachts abrufen, und die Bank verlangte eine Freigabe, die um
// die Uhrzeit niemand geben konnte. Ein Abruf von Hand räumt es weg. Ohne Server fragt niemand.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { abrufstand, serverBetrieb } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Hinweis } from "../bausteine/Bedienung";
import { useFrisch } from "../bausteine/frisch";
import { heute } from "../bausteine/zeit";
import { AbrufBlatt } from "./AbrufBlatt";

export function Freigabehinweis({ nurZugang }: { /** Auf der Seite eines Kontos: nur seine Bank. */ nurZugang?: string }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const { stand } = useFrisch(serverBetrieb() ? () => abrufstand(heute()) : null, "freigaben", { bereiche: ["fints", "konten"] });
  const [offen, setOffen] = useState<string | null>(null);
  const wartend = (stand.wert?.zugaenge ?? []).filter((z) => z.freigabeNoetigSeit && (!nurZugang || z.zugangId === nurZugang));
  return (
    <>
      {wartend.map((z) => (
        <Hinweis key={z.zugangId} weiter={t("neu.bank.jetztAbrufen")} onKlick={() => setOffen(z.zugangId)}>
          {t("neu.bank.freigabeNoetig", { bank: z.bezeichnung, datum: datum.mitJahr(z.freigabeNoetigSeit!) })}
        </Hinweis>
      ))}
      {/* Nicht an `wartend` gebunden: ein gelungener Abruf nimmt den Hinweis weg, sein Ergebnis soll stehen bleiben. */}
      {offen && <AbrufBlatt zugangId={offen} onSchliessen={() => setOffen(null)} />}
    </>
  );
}
