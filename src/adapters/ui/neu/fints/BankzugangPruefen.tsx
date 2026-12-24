// Die Anmeldung prüfen: mit der PIN anmelden, sehen, welche Konten die Bank meldet und was sie dazu
// sagt. Buchungen holt es keine. Meldet sie ein Konto, das noch niemand übernommen hat, geht das
// gleich hier.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Bankzugangspruefung, Bankzugangszeile } from "../../../../application";
import { bankzugaenge, bankzugangPruefen } from "../../../dienstzugang";
import { Aufklapper } from "../bausteine/Bedienung";
import { Blatt } from "../bausteine/Blatt";
import { Formular } from "../bausteine/Formular";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { keineBank, PinFeld, TanBlatt, Unterwegs, useBankfrage } from "./Bankfrage";
import { KontenUebernehmen } from "./KontenUebernehmen";

export function BankzugangPruefen({ z, onSchliessen }: { z: Bankzugangszeile; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const bank = useBankfrage();
  const [pin, setPin] = useState("");
  const [p, setP] = useState<Bankzugangspruefung | null>(null);
  const grund = keineBank(z.kannTaeglich);

  const pruefen = async () => {
    const { ergebnis, absage } = await bank.fuehren(pin, async (fragen, sauber) => {
      // Frisch geholt: die Prüfung schreibt den Zugang mit neuen Bankparametern zurück.
      const zugang = (await bankzugaenge()).find((x) => x.id === z.id);
      if (!zugang) throw new Error(t("fehler.bankzugang.unbekannt"));
      const antwort = await bankzugangPruefen(zugang, pin, fragen);
      return { ...antwort, hinweise: antwort.hinweise.map(sauber), bankNachrichten: antwort.bankNachrichten.map(sauber) };
    });
    if (absage !== undefined) return absage;
    setPin("");
    setP(ergebnis!);
  };

  return (
    <Blatt titel={t("neu.bank.pruefen")} stelle={p ? "ergebnis" : "pin"} onSchliessen={onSchliessen}>
      {grund ? (
        <p>{t(grund)}</p>
      ) : p ? (
        <>
          <p>{t("neu.bank.anmeldungGeht")}</p>
          {p.bankNachrichten.length > 0 && <Texte titel={t("neu.bank.nachrichten")} texte={p.bankNachrichten} />}
          <KontenUebernehmen zugangId={z.id} pruefung={p} onFertig={() => {}} />
          {p.hinweise.length > 0 && (
            <Aufklapper text={t("neu.bank.rueckmeldungen")}>
              <Texte texte={p.hinweise} />
            </Aufklapper>
          )}
        </>
      ) : (
        <>
          <Formular knopf={t(bank.laeuft ? "neu.bank.laeuft" : "neu.bank.pruefenKnopf")} onSpeichern={pruefen}>
            <PinFeld wert={pin} onAendern={setPin} ueberFints={z.kannTaeglich} />
            {bank.laeuft && <Unterwegs />}
          </Formular>
        </>
      )}
      {bank.frage && <TanBlatt frage={bank.frage} onFertig={bank.schliessen} />}
    </Blatt>
  );
}

function Texte({ titel, texte }: { titel?: string; texte: readonly string[] }) {
  return (
    <Block titel={titel}>
      <Liste>
        {texte.map((x, i) => (
          <Zeile key={i} name={x} />
        ))}
      </Liste>
    </Block>
  );
}
