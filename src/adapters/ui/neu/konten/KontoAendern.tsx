// Ein Konto ändern: Name und wofür es da ist, dahinter Art, IBAN und wem es gehört. Geschrieben
// wird nur, was jemand geändert hat (`kontoAendern`). Den Stand ändert man hier nicht: daran
// hinge jeder frühere, dafür gibt es „Kontostand abgleichen".

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Kontoaenderung, Kontoangaben } from "../../../../application";
import { kontoAendern, kontoangaben } from "../../../dienstzugang";
import { Blatt } from "../bausteine/Blatt";
import { Formular, Textfeld } from "../bausteine/Formular";
import { useFrisch } from "../bausteine/frisch";
import { Liste, Schalterzeile } from "../bausteine/Liste";
import { useAngefasst } from "../bausteine/angefasst";
import { Geladenes } from "../bausteine/Zustaende";
import { Artfeld } from "./KontoNeu";
import { Wofuerfeld, type Wofuer } from "./Wofuerfeld";

export function KontoAendern({ kontoId, onSchliessen }: { kontoId: string; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(async () => ({ angaben: await kontoangaben(kontoId) }), kontoId, { bereiche: ["konten", "stammdaten"] });
  return (
    <Blatt titel={t("neu.konto.aendern")} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {({ angaben }) => (angaben ? <Maske k={angaben} onFertig={onSchliessen} /> : <p>{t("neu.konten.weg")}</p>)}
      </Geladenes>
    </Blatt>
  );
}

function Maske({ k, onFertig }: { k: Kontoangaben; onFertig: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(k.name);
  const [wofuer, setWofuer] = useState<Wofuer>(k.klasse);
  const [typ, setTyp] = useState(k.typ);
  const [iban, setIban] = useState(k.iban ?? "");
  const [inhaber, setInhaber] = useState(k.inhaberIds);
  const namen = k.personen.filter((p) => inhaber.includes(p.id)).map((p) => p.name);
  return (
    <Formular
      satz={[t(`neu.konto.art.${typ}`), iban.trim(), namen.length > 0 && t("neu.konto.gehoert", { namen: namen.join(", ") })].filter(Boolean).join(", ")}
      annahmen={
        <>
          <Artfeld wert={typ} onAendern={setTyp} />
          <Textfeld name={t("neu.konto.iban")} wert={iban} onAendern={setIban} />
          {k.personen.length > 0 && <Inhaber personen={k.personen} gewaehlt={inhaber} onAendern={setInhaber} />}
        </>
      }
      onSpeichern={async () => {
        const a: Kontoaenderung = {
          ...(name.trim() !== k.name ? { name } : {}),
          ...(wofuer && wofuer !== k.klasse ? { klasse: wofuer } : {}),
          ...(typ !== k.typ ? { typ } : {}),
          ...(iban.trim() !== (k.iban ?? "") ? { iban } : {}),
          ...(inhaber !== k.inhaberIds ? { inhaberIds: inhaber } : {}),
        };
        if (Object.keys(a).length > 0) await kontoAendern(k.id, a);
        onFertig();
      }}
    >
      <Textfeld name={t("neu.konto.name")} wert={name} onAendern={setName} pflicht hoechstens={60} />
      <Wofuerfeld wert={wofuer} onAendern={setWofuer} offenMoeglich={false} />
    </Formular>
  );
}

function Inhaber({ personen, gewaehlt, onAendern }: { personen: Kontoangaben["personen"]; gewaehlt: readonly string[]; onAendern: (ids: readonly string[]) => void }) {
  const { t } = useTranslation();
  const angefasst = useAngefasst();
  return (
    <div className="n-feld" role="group" aria-label={t("neu.konto.gehoertWem")}>
      <span className="n-feld-name">{t("neu.konto.gehoertWem")}</span>
      <Liste>
        {personen.map((p) => (
          <Schalterzeile
            key={p.id}
            name={p.name}
            an={gewaehlt.includes(p.id)}
            onSchalten={(an) => {
              angefasst();
              // Eine Kennung ohne Person (sie wurde gelöscht) bleibt stehen, statt still zu verschwinden.
              onAendern(an ? [...gewaehlt, p.id] : gewaehlt.filter((id) => id !== p.id));
            }}
          />
        ))}
      </Liste>
    </div>
  );
}
