// Bank abrufen: bei welcher Bank, dann der Abruf selbst (`Abruf.tsx`). Ohne Bankzugang führt es
// gleich zum Anlegen.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { bankzugangsseite } from "../../../dienstzugang";
import { Sachwahl } from "../bausteine/Bedienung";
import { Blatt } from "../bausteine/Blatt";
import { useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { heute } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { Abruf } from "./Abruf";
import { BankzugangNeu } from "./BankzugangNeu";

export function AbrufBlatt({ zugangId, onSchliessen }: { /** Ohne Angabe wählt man, wenn es mehrere gibt. */ zugangId?: string; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => bankzugangsseite(heute()), "zugaenge", { bereiche: ["fints", "konten"] });
  const [gewaehlt, setGewaehlt] = useState(zugangId ?? "");
  // Während die Bank gefragt wird und danach steht die Wahl nicht mehr da: ein Wechsel nähme beides weg.
  const [unterwegs, setUnterwegs] = useState(false);
  const [anlegen, setAnlegen] = useState(false);
  return (
    <Blatt titel={t("neu.bank.abrufen")} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(zugaenge) => {
          const z = zugaenge.find((x) => x.id === gewaehlt) ?? (zugangId ? undefined : zugaenge[0]);
          if (!z) {
            return (
              <Leer titel={t(zugangId ? "fehler.bankzugang.unbekannt" : "neu.bank.keinZugang")} aktion={<Knopf onKlick={() => setAnlegen(true)}>{t("neu.bank.anlegen")}</Knopf>} />
            );
          }
          return (
            <>
              {!zugangId && zugaenge.length > 1 && !unterwegs && <Sachwahl name={t("neu.bank.welche")} wert={z.id} onWahl={setGewaehlt} optionen={zugaenge.map((x) => ({ wert: x.id, text: x.name }))} />}
              <Abruf key={z.id} z={z} onUnterwegs={setUnterwegs} />
            </>
          );
        }}
      </Geladenes>
      {anlegen && <BankzugangNeu onSchliessen={() => setAnlegen(false)} />}
    </Blatt>
  );
}
