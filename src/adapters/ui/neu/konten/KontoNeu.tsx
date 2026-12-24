// Ein Konto ohne Bank anlegen: Name, wofür es da ist, was heute darauf liegt. Die Art folgt aus
// dem Namen und lässt sich hinter „Ändern" berichtigen.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { KONTOTYPEN, typAusName, type Kontotyp } from "../../../../application";
import { kontoAnlegen } from "../../../dienstzugang";
import { Blatt } from "../bausteine/Blatt";
import { Betragsfeld, Formular, Textfeld, useAnnahmen, Wahlfeld } from "../bausteine/Formular";
import { Wofuerfeld, type Wofuer } from "./Wofuerfeld";

export function KontoNeu({ onAngelegt, onSchliessen }: { onAngelegt: (kontoId: string) => void; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [wofuer, setWofuer] = useState<Wofuer>("");
  const [stand, setStand] = useState<number | null>(null);
  const { werte, aendern } = useAnnahmen<{ typ: Kontotyp; iban: string }>({ typ: typAusName(name), iban: "" });
  return (
    <Blatt titel={t("neu.konto.neu")} onSchliessen={onSchliessen}>
      <Formular
        satz={[t(`neu.konto.art.${werte.typ}`), werte.iban.trim()].filter(Boolean).join(", ")}
        annahmen={
          <>
            <Artfeld wert={werte.typ} onAendern={(typ) => aendern("typ", typ)} />
            <Textfeld name={t("neu.konto.iban")} wert={werte.iban} onAendern={(iban) => aendern("iban", iban)} />
          </>
        }
        onSpeichern={async () => {
          if (!wofuer) return t("neu.konto.wofuerFehlt");
          const konto = await kontoAnlegen({ bezeichnung: name, typ: werte.typ, klasse: wofuer, iban: werte.iban, saldo: stand ?? 0 });
          onAngelegt(konto.id);
        }}
      >
        <Textfeld name={t("neu.konto.name")} wert={name} onAendern={setName} pflicht hoechstens={60} platzhalter={t("neu.konto.beispiel")} />
        <Wofuerfeld wert={wofuer} onAendern={setWofuer} />
        {/* Nicht Pflicht: vor einer Datei gehört hier nichts hin, ihre Buchungen zählten sonst doppelt. */}
        <Betragsfeld name={t("neu.konto.standHeute")} cent={stand} onAendern={setStand} hinweis={t("neu.konto.standHinweis")} />
      </Formular>
    </Blatt>
  );
}

export function Artfeld({ wert, onAendern }: { wert: Kontotyp; onAendern: (typ: Kontotyp) => void }) {
  const { t } = useTranslation();
  return <Wahlfeld name={t("neu.konto.artFeld")} wert={wert} onAendern={(w) => onAendern(w as Kontotyp)} optionen={KONTOTYPEN.map((k) => ({ wert: k, text: t(`neu.konto.art.${k}`) }))} />;
}
