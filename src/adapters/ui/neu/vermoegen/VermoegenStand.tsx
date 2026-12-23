// Vermögen, Stand: was bleibt, was besessen und was geschuldet wird, darunter jede Zeile, aus
// der die Summen bestehen. Ein Konto führt zu seinen Buchungen, alles andere öffnet sein Blatt.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Eintragsart, Vermoegensposten, Vermoegensstand } from "../../../../application";
import { vermoegensstand } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Aufklapper } from "../bausteine/Bedienung";
import { useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { useRahmen } from "../bausteine/rahmenKontext";
import { Betrag, GrosseZahl, Karte, Karten } from "../bausteine/Zahlen";
import { heute } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { DepotBlatt } from "./DepotBlatt";
import { HAENGT_AN, type EintragAngabe } from "./teile";
import { VermoegenBlatt } from "./VermoegenBlatt";
import { VermoegenNeu } from "./VermoegenNeu";
import { VorsorgeWahl } from "./VorsorgeWahl";

export function VermoegenStand() {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => vermoegensstand(heute()), "stand", HAENGT_AN);
  const [eintrag, setEintrag] = useState<EintragAngabe | null>(null);
  const [depot, setDepot] = useState<{ id: string; name: string } | null>(null);
  const [offen, setOffen] = useState<"neu" | "vorsorge" | null>(null);
  const zu = () => setOffen(null);
  return (
    <>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(s) => (
          <>
            {s.konten.length + s.depots.length + s.vermoegenswerte.length + s.offen.length === 0 ? (
              <Leer titel={t("neu.vermoegen.leer")}>{t("neu.vermoegen.leerText")}</Leer>
            ) : (
              <Inhalt s={s} onEintrag={setEintrag} onDepot={setDepot} />
            )}
            <Knopf onKlick={() => setOffen("neu")}>{t("neu.vermoegen.eintragen")}</Knopf>
            {s.mitVorsorge && (
              <Liste>
                <Zeile name={t("neu.vermoegen.wahlVorsorge.titel")} weiter={t("neu.ansehen")} onKlick={() => setOffen("vorsorge")} />
              </Liste>
            )}
            {s.beendet.length > 0 && (
              <Aufklapper text={t("neu.vermoegen.beendete", { count: s.beendet.length })}>
                <Liste>
                  {s.beendet.map((p) => (
                    <Posten key={p.id} p={p} art={p.art} onKlick={() => setEintrag({ art: p.art, id: p.id, name: p.name })} />
                  ))}
                </Liste>
              </Aufklapper>
            )}
          </>
        )}
      </Geladenes>
      {eintrag && <VermoegenBlatt eintrag={eintrag} onSchliessen={() => setEintrag(null)} />}
      {depot && <DepotBlatt depot={depot} onSchliessen={() => setDepot(null)} />}
      {offen === "neu" && <VermoegenNeu onSchliessen={zu} />}
      {offen === "vorsorge" && <VorsorgeWahl onSchliessen={zu} />}
    </>
  );
}

function Inhalt({ s, onEintrag, onDepot }: { s: Vermoegensstand; onEintrag: (e: EintragAngabe) => void; onDepot: (d: { id: string; name: string }) => void }) {
  const { t } = useTranslation();
  const { oeffnen } = useRahmen();
  const gruppe = (titel: string, posten: readonly Vermoegensposten[], onKlick: (p: Vermoegensposten) => void, art?: Eintragsart) =>
    posten.length > 0 && (
      <Block titel={t(`neu.vermoegen.${titel}`)}>
        <Liste>
          {posten.map((p) => (
            <Posten key={p.id} p={p} art={art} onKlick={() => onKlick(p)} />
          ))}
        </Liste>
      </Block>
    );
  const eintrag = (art: Eintragsart) => (p: Vermoegensposten) => onEintrag({ art, id: p.id, name: p.name });
  return (
    <>
      <GrosseZahl ueber={t("neu.vermoegen.alles")} wert={<Betrag cent={s.netto} />} />
      <Karten>
        <Karte name={t("neu.vermoegen.besitzt")} wert={<Betrag cent={s.besitz} />} />
        <Karte name={t("neu.vermoegen.schuldest")} wert={<Betrag cent={s.schulden} />} />
      </Karten>
      {gruppe("konten", s.konten, (p) => oeffnen("konten", { angabe: p.id }))}
      {gruppe("depots", s.depots, onDepot)}
      {gruppe("besitz", s.vermoegenswerte, eintrag("vermoegenswert"), "vermoegenswert")}
      {gruppe("schulden", s.offen, eintrag("schuld"), "schuld")}
    </>
  );
}

function Posten({ p, art, onKlick }: { p: Vermoegensposten; art?: Eintragsart; onKlick: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const weg = p.beendet && art && t(`neu.vermoegen.weg.${art}`);
  // Steht Beendetes noch unter dem, was zählt, dann nur, weil sein letzter Wert von heute ist.
  const klein = weg ? (p.am === heute() ? t("neu.vermoegen.nochHeute", { wie: weg }) : weg) : p.am && t("neu.vermoegen.stand", { datum: datum.mitJahr(p.am) });
  return <Zeile name={p.name} klein={klein} wert={p.betrag === undefined ? t("neu.vermoegen.keinWert") : <Betrag cent={p.betrag} />} onKlick={onKlick} />;
}
