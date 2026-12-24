// Die Konten, die die Bank gemeldet hat: jedes neu anlegen, mit einem vorhandenen verbinden oder
// weglassen. Wird es neu, ist die eine Frage, wofür es da ist.

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Bankkontenwahl, Bankkonto, Bankkontouebernahme, Bankzugangspruefung } from "../../../../application";
import { bankkontenUebernehmen, bankkontenwahl } from "../../../dienstzugang";
import { useFrisch } from "../bausteine/frisch";
import { Formular, Wahlfeld } from "../bausteine/Formular";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Betrag } from "../bausteine/Zahlen";
import { Geladenes } from "../bausteine/Zustaende";
import { Wofuerfeld, type Wofuer } from "../konten/Wofuerfeld";

const NEU = "neu";
const NICHT = "nicht";

export function KontenUebernehmen({ zugangId, pruefung, onFertig }: { zugangId: string; pruefung: Bankzugangspruefung; /** Mit den Kennungen unserer Konten; leer, wenn keines übernommen wurde. */ onFertig: (kontoIds: readonly string[]) => void }) {
  const gemeldet = pruefung.konten.map((k) => ({ schluessel: k.schluessel, ...(k.iban ? { iban: k.iban } : {}) }));
  const { stand, nochmal } = useFrisch(() => bankkontenwahl(zugangId, gemeldet), zugangId, { bereiche: ["konten", "fints"] });
  return (
    <Geladenes stand={stand} onNochmal={nochmal}>
      {(wahl) => <Zuordnung zugangId={zugangId} pruefung={pruefung} wahl={wahl} onFertig={onFertig} />}
    </Geladenes>
  );
}

function Zuordnung({ zugangId, pruefung, wahl, onFertig }: { zugangId: string; pruefung: Bankzugangspruefung; wahl: Bankkontenwahl; onFertig: (kontoIds: readonly string[]) => void }) {
  const { t } = useTranslation();
  const [ziele, setZiele] = useState<Record<string, string>>(() => ({ ...wahl.vorschlag }));
  const [wofuer, setWofuer] = useState<Record<string, Wofuer>>({});
  const offen = pruefung.konten.filter((k) => k.kannUmsaetze && !(k.schluessel in wahl.verbunden));
  const uebrige = pruefung.konten.filter((k) => !offen.includes(k));
  const ziel = (k: Bankkonto) => ziele[k.schluessel] ?? NEU;
  // Wurde ein Konto inzwischen gelöscht oder anderswo verbunden, gilt die Wahl nicht mehr.
  useEffect(() => {
    setZiele((z) => Object.fromEntries(Object.entries(z).filter(([, id]) => id === NEU || id === NICHT || wahl.konten.some((k) => k.id === id))));
  }, [wahl]);

  const speichern = async () => {
    const uebernahmen: Bankkontouebernahme[] = [];
    for (const k of offen) {
      const z = ziel(k);
      if (z === NICHT) continue;
      const w = wofuer[k.schluessel];
      if (z !== NEU) uebernahmen.push({ schluessel: k.schluessel, kontoId: z });
      else if (!w) return t("neu.bank.wofuerFehlt", { name: k.bezeichnung });
      else uebernahmen.push({ schluessel: k.schluessel, neu: { name: k.bezeichnung, klasse: w, ...(k.iban ? { iban: k.iban } : {}) } });
    }
    onFertig(uebernahmen.length > 0 ? await bankkontenUebernehmen(zugangId, uebernahmen) : []);
  };

  return (
    <>
      {offen.length > 0 && (
        <Formular knopf={t("neu.bank.uebernehmen")} onSpeichern={speichern}>
          {offen.map((k) => (
            <Block key={k.schluessel} titel={k.bezeichnung}>
              <Liste>
                <Zeile name={t("neu.bank.standBank")} klein={k.iban ?? k.schluessel.replace("|", " ")} wert={saldo(pruefung, k)} />
              </Liste>
              <Wahlfeld
                name={t("neu.bank.wasTun", { name: k.bezeichnung })}
                wert={ziel(k)}
                onAendern={(w) => setZiele((z) => ({ ...z, [k.schluessel]: w }))}
                optionen={[
                  { wert: NEU, text: t("neu.bank.alsNeues") },
                  // Was schon einem anderen Konto dieser Liste gehört, steht nicht noch einmal zur Wahl.
                  ...wahl.konten.filter((x) => ziel(k) === x.id || !Object.values(ziele).includes(x.id)).map((x) => ({ wert: x.id, text: t("neu.bank.istMein", { name: x.name }) })),
                  { wert: NICHT, text: t("neu.bank.nichtUebernehmen") },
                ]}
              />
              {ziel(k) === NEU && <Wofuerfeld wert={wofuer[k.schluessel] ?? ""} onAendern={(w) => setWofuer((v) => ({ ...v, [k.schluessel]: w }))} />}
            </Block>
          ))}
        </Formular>
      )}
      {uebrige.length > 0 && (
        <Block titel={offen.length > 0 ? t("neu.bank.ausserdem") : t("neu.bank.kontenDerBank")}>
          <Liste>
            {uebrige.map((k) => (
              <Zeile
                key={k.schluessel}
                name={k.bezeichnung}
                klein={k.schluessel in wahl.verbunden ? t("neu.bank.verbundenMit", { name: wahl.verbunden[k.schluessel] }) : k.kannDepot ? t("neu.bank.depotText") : t("neu.bank.nichtAbrufbar")}
                wert={saldo(pruefung, k)}
              />
            ))}
          </Liste>
        </Block>
      )}
    </>
  );
}

const saldo = (p: Bankzugangspruefung, k: Bankkonto) => (p.salden[k.schluessel] !== undefined ? <Betrag cent={p.salden[k.schluessel]} /> : undefined);
