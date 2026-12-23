// Konten, Stand: was auf einem Konto frei ist und wie die Zahl zustande kommt, Abzug für Abzug.
//
// frei = Stand − Σ Gruppen + unterwegs. Was noch HEREINKOMMT, steht als eigener Block darunter
// und zählt nicht: ausgeben kann man erst, was da ist.

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Abzugsposten, ErwarteterEingang, Kontoseite, Kontostandsicht } from "../../../../application";
import { kontostand, letztesKontoMerken } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Aufklapper } from "../bausteine/Bedienung";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Knopf, Knopfreihe } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { useRahmen } from "../bausteine/rahmenKontext";
import { Betrag, GrosseZahl } from "../bausteine/Zahlen";
import { heute } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { BuchungEintragen } from "./BuchungEintragen";
import { Kontowahl, useKontenliste } from "./Kontowahl";

export function KontenStand() {
  const { t } = useTranslation();
  const { angabe, altOeffnen } = useRahmen();
  const { konten, merken } = useKontenliste();
  const { stand, nochmal } = useFrisch(() => kontostand(angabe ?? null, heute()), angabe ?? "", HAENGT_AM_GELD);
  const sicht = stand.wert;
  useEffect(() => {
    if (sicht) merken(sicht.konten);
  }, [sicht]);
  // Beim Wechsel bleibt die Auswahl stehen, während das andere Konto geholt wird.
  const auswahl = sicht?.konten ?? konten;
  const wert = angabe ?? sicht?.konto?.id;
  return (
    <>
      {auswahl && auswahl.length > 0 && <Kontowahl konten={auswahl} wert={wert ?? ""} />}
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(s) =>
          s.konto ? (
            <Konto sicht={s} k={s.konto} />
          ) : s.konten.length > 0 ? (
            <Leer titel={t("neu.konten.weg")} />
          ) : (
            <Leer titel={t("neu.konten.leer")} aktion={<Knopf onKlick={() => altOeffnen("konten", "kontenverwaltung")}>{t("neu.konten.leerKnopf")}</Knopf>}>
              {t("neu.konten.leerText")}
            </Leer>
          )
        }
      </Geladenes>
    </>
  );
}

function Konto({ sicht, k }: { sicht: Kontostandsicht; k: Kontoseite }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const { altOeffnen } = useRahmen();
  const [eintragen, setEintragen] = useState(false);
  // Die alte Oberfläche öffnet das zuletzt gewählte Konto; es soll dieses sein.
  const dort = async () => {
    await letztesKontoMerken(k.id).catch(() => undefined);
    altOeffnen("konten");
  };
  const bis = datum.ohneJahr(sicht.bis);
  // Geht nichts ab, wäre die Rechnung zweimal dieselbe Zahl.
  const verplant = k.gruppen.length > 0 || k.unterwegs !== 0;
  return (
    <>
      {k.depot ? (
        <GrosseZahl ueber={t("neu.konten.depotwert")} wert={<Betrag cent={k.depot.wert} />} unter={t("neu.wertVom", { datum: datum.mitJahr(k.depot.stichtag) })} />
      ) : k.frei === null ? (
        <GrosseZahl ueber={t("neu.konten.stand")} wert={<Betrag cent={k.stand} />} unter={t("neu.konten.stillgelegt")} />
      ) : (
        <GrosseZahl
          ueber={t("neu.freiBis", { datum: bis })}
          wert={<Betrag cent={k.frei} />}
          unter={t(k.frei >= 0 ? (k.liquide ? "neu.konten.nichtVerplant" : "neu.konten.nichtImAlltag") : verplant ? "neu.konten.verplant" : "neu.konten.minus")}
        />
      )}
      {k.frei !== null && verplant &&<Rechnung k={k} frei={k.frei} konten={sicht.konten} />}
      {k.erwartet.length > 0 && <Eingaenge bis={bis} erwartet={k.erwartet} konten={sicht.konten} />}
      {k.frei !== null && (
        <Knopfreihe>
          <Knopf zweit onKlick={() => setEintragen(true)}>
            {t("neu.konten.eintragen")}
          </Knopf>
          <Knopf zweit onKlick={() => void dort()}>
            {t("neu.konten.abrufen")}
          </Knopf>
        </Knopfreihe>
      )}
      {eintragen && <BuchungEintragen kontoId={k.id} onSchliessen={() => setEintragen(false)} />}
      <Aufklapper>
        <Liste>
          <Zeile name={t("neu.konten.aendern")} weiter={t("neu.oeffnen")} onKlick={() => altOeffnen("konten", "kontenverwaltung")} />
        </Liste>
      </Aufklapper>
    </>
  );
}

function Rechnung({ k, frei, konten }: { k: Kontoseite; frei: number; konten: Kontostandsicht["konten"] }) {
  const { t } = useTranslation();
  return (
    <Block titel={t("neu.konten.rechnung")}>
      <Liste>
        <Zeile name={t("neu.konten.stand")} wert={<Betrag cent={k.stand} />} />
        {k.gruppen.map((g) => (
          <Zeile
            key={g.art}
            name={<b>{t(`neu.konten.gruppe.${g.art}`)}</b>}
            wert={<Betrag cent={-g.summe} />}
            posten={g.posten.map((p) => ({ id: `${p.quelle} ${p.id} ${p.datum ?? ""} ${p.ueberfaelligSeit ?? ""}`, name: p.bezeichnung, zusatz: <Wann p={p} konten={konten} />, wert: <Betrag cent={p.betrag} /> }))}
          />
        ))}
        {k.unterwegs !== 0 && <Zeile name={<b>{t("neu.konten.unterwegs")}</b>} klein={t("neu.konten.unterwegsText")} wert={<Betrag cent={k.unterwegs} vorzeichen />} />}
        <Zeile stark name={t("neu.konten.frei")} wert={<Betrag cent={frei} />} />
      </Liste>
    </Block>
  );
}

/** Wann ein Posten abgeht: überfällig in Warnfarbe, vorgemerkt als Wort, sonst nur der Tag. */
function Wann({ p, konten }: { p: Pick<Abzugsposten, "datum" | "ueberfaelligSeit" | "vorgemerkt" | "gegenkontoId">; konten: Kontostandsicht["konten"] }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const ziel = p.gegenkontoId && konten.find((k) => k.id === p.gegenkontoId)?.name;
  return (
    <span className="n-leise">
      {ziel && `${t("neu.konten.nach", { konto: ziel })} `}
      {p.ueberfaelligSeit ? <span className="n-falsch">{t("neu.konten.ueberfaellig", { datum: datum.mitJahr(p.ueberfaelligSeit) })}</span> : p.datum && datum.ohneJahr(p.datum)}
      {p.vorgemerkt && ` ${t("neu.konten.vorgemerkt")}`}
    </span>
  );
}

function Eingaenge({ bis, erwartet, konten }: { bis: string; erwartet: readonly ErwarteterEingang[]; konten: Kontostandsicht["konten"] }) {
  const { t } = useTranslation();
  const von = (e: ErwarteterEingang) => e.vonKontoId && konten.find((k) => k.id === e.vonKontoId)?.name;
  return (
    <Block titel={t("neu.konten.erwartet", { datum: bis })}>
      <p className="n-leise">{t("neu.konten.erwartetText")}</p>
      <Liste>
        {erwartet.map((e) => (
          <Zeile
            key={`${e.quelle} ${e.id} ${e.datum ?? ""} ${e.ueberfaelligSeit ?? ""}`}
            name={e.bezeichnung}
            klein={
              <>
                {von(e) && `${t("neu.konten.vonKonto", { konto: von(e) })} `}
                <Wann p={e} konten={konten} />
              </>
            }
            wert={<Betrag cent={e.betrag} vorzeichen />}
            wertKlein={
              e.angerechnet ? (
                <>
                  {t("neu.konten.angerechnet")} <Betrag cent={e.angerechnet} />
                </>
              ) : undefined
            }
          />
        ))}
      </Liste>
    </Block>
  );
}
