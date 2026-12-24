// Ein Konto dazunehmen: von der Bank, von Hand oder aus einer Datei. Auch der erste Schritt für
// jemanden, der noch gar keines hat (Übersicht und Konten zeigen dann nur diesen Knopf).

import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Blatt } from "../bausteine/Blatt";
import { Knopf } from "../bausteine/Knopf";
import { Liste, Zeile } from "../bausteine/Liste";
import { useRahmen } from "../bausteine/rahmenKontext";
import { Leer } from "../bausteine/Zustaende";
import { DateiEinlesen } from "../import/DateiEinlesen";
import { KontoNeu } from "../konten/KontoNeu";
import { BankzugangNeu } from "./BankzugangNeu";

export function KontoDazu({ bleiben = false, onSchliessen }: { bleiben?: boolean; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { oeffnen } = useRahmen();
  const [weg, setWeg] = useState<"bank" | "hand" | "datei" | null>(null);
  const zurueck = () => setWeg(null);
  return (
    <Blatt titel={t("neu.konto.neu")} onSchliessen={onSchliessen}>
      <Liste>
        <Zeile name={t("neu.konto.vonBank")} klein={t("neu.konto.vonBankText")} weiter={t("neu.weiter")} onKlick={() => setWeg("bank")} />
        <Zeile name={t("neu.konto.ohneBank")} klein={t("neu.konto.ohneBankText")} weiter={t("neu.weiter")} onKlick={() => setWeg("hand")} />
        <Zeile name={t("neu.konto.ausDatei")} klein={t("neu.konto.ausDateiText")} weiter={t("neu.weiter")} onKlick={() => setWeg("datei")} />
      </Liste>
      {weg === "bank" && <BankzugangNeu onSchliessen={zurueck} />}
      {weg === "datei" && <DateiEinlesen onSchliessen={zurueck} />}
      {weg === "hand" && (
        <KontoNeu
          onSchliessen={zurueck}
          onAngelegt={(id) => {
            onSchliessen();
            if (!bleiben) oeffnen("konten", { seite: "stand", angabe: id });
          }}
        />
      )}
    </Blatt>
  );
}

/**
 * Der leere Anfang: was dasteht (`leer`), und das Blatt dahinter. Das Blatt gehört NEBEN die
 * Abfrage der Seite, nicht in ihren leeren Zustand: mit dem ersten Konto ist der weg, und das
 * Blatt verschwände mitten im Abruf mit ihm.
 */
export function useKontoDazu({ titel = "neu.konten.leer", text = "neu.konten.leerText", bleiben = false }: { titel?: string; text?: string; /** Danach hier weitermachen (ein Formular), statt das Konto zu zeigen. */ bleiben?: boolean } = {}): {
  readonly leer: ReactNode;
  readonly blatt: ReactNode;
  readonly oeffnen: () => void;
} {
  const { t } = useTranslation();
  const [offen, setOffen] = useState(false);
  const auf = () => setOffen(true);
  return {
    oeffnen: auf,
    leer: (
      <Leer titel={t(titel)} aktion={<Knopf onKlick={auf}>{t("neu.konten.leerKnopf")}</Knopf>}>
        {t(text)}
      </Leer>
    ),
    blatt: offen && <KontoDazu bleiben={bleiben} onSchliessen={() => setOffen(false)} />,
  };
}
