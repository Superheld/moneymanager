// Das Blatt eines Depots: sein Wert laut Bank, über welches Konto gekauft wird, der Verlauf und
// die Papiere. Der Stift ändert, was die Bank nicht weiss: dieses Konto, und ob es zur Vorsorge
// zählt.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Depotblatt } from "../../../../application";
import { depotAngabenAendern, depotblatt, depotverlauf } from "../../../dienstzugang";
import { useDatum, useGeld } from "../../bausteine/einstellungenKontext";
import { Blatt } from "../bausteine/Blatt";
import { Formular, useAnnahmen, Wahlfeld } from "../bausteine/Formular";
import { useFrisch } from "../bausteine/frisch";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { useRahmen } from "../bausteine/rahmenKontext";
import { Betrag, GrosseZahl } from "../bausteine/Zahlen";
import { heute } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";
import { KEINER } from "./felder";
import { alsAntwort, HAENGT_AN, Papierliste, Spannenverlauf, Vorsorgefeld } from "./teile";

export function DepotBlatt({ depot, onSchliessen }: { depot: { readonly id: string; readonly name: string }; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => alsAntwort(depotblatt(depot.id, heute())), depot.id, HAENGT_AN);
  const [aendern, setAendern] = useState(false);
  const d = stand.wert?.da;
  return (
    <Blatt titel={d?.name ?? depot.name} stelle={depot.id} onSchliessen={onSchliessen} onBearbeiten={d ? () => setAendern(true) : undefined}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {({ da }) => (da ? <Inhalt d={da} /> : <p>{t("neu.vermoegen.depot.weg")}</p>)}
      </Geladenes>
      {aendern && d && <DepotAendern d={d} onSchliessen={() => setAendern(false)} />}
    </Blatt>
  );
}

function Inhalt({ d }: { d: Depotblatt }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const datum = useDatum();
  const { oeffnen } = useRahmen();
  const k = d.verrechnungskonto;
  return (
    <>
      <GrosseZahl
        wert={d.wert === undefined ? t("neu.vermoegen.keinWert") : <Betrag cent={d.wert} />}
        unter={d.am ? t("neu.vermoegen.depot.wert", { datum: datum.mitJahr(d.am) }) : t("neu.vermoegen.depot.keinWert")}
      />
      <Liste>
        {k ? (
          <Zeile
            name={t("neu.vermoegen.depot.konto")}
            klein={k.name}
            wert={<Betrag cent={k.stand} />}
            wertKlein={d.vorsorge && !k.zaehlt ? t("neu.vermoegen.depot.zaehltNicht") : undefined}
            onKlick={() => oeffnen("konten", { angabe: k.id })}
          />
        ) : (
          <Zeile name={t("neu.vermoegen.depot.konto")} wert={t("neu.vermoegen.depot.keinKonto")} />
        )}
        {d.vorsorge !== undefined && <Zeile name={t("neu.vermoegen.vorsorge")} wert={t(d.vorsorge ? "neu.vermoegen.ja" : "neu.vermoegen.nein")} />}
      </Liste>
      {d.wert !== undefined && (
        <Spannenverlauf titel={t("neu.vermoegen.depot.verlauf", { symbol: geld.symbol })} laden={(spanne) => depotverlauf(d.id, spanne, heute())} sache={d.id} cent={(s) => s.wert}>
          {(s, name) => (
            <Liste>
              <Zeile name={name} wert={<Betrag cent={s.wert} />} />
            </Liste>
          )}
        </Spannenverlauf>
      )}
      <Block titel={t("neu.vermoegen.papiereImDepot")}>
        <Papierliste papiere={d.papiere} genau />
      </Block>
    </>
  );
}

function DepotAendern({ d, onSchliessen }: { d: Depotblatt; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const bisher = d.verrechnungskonto?.id ?? KEINER;
  const { werte, aendern } = useAnnahmen({ kontoId: bisher, vorsorge: d.vorsorge });
  const speichern = async () => {
    const aenderung = {
      ...(werte.kontoId === bisher ? {} : { verrechnungskontoId: werte.kontoId || null }),
      ...(werte.vorsorge === d.vorsorge ? {} : { vorsorge: werte.vorsorge }),
    };
    if (Object.keys(aenderung).length > 0) await depotAngabenAendern(d.id, aenderung);
    onSchliessen();
  };
  return (
    <Blatt titel={t("neu.bearbeiten", { name: d.name })} onSchliessen={onSchliessen}>
      <Formular onSpeichern={speichern}>
        <Wahlfeld
          name={t("neu.vermoegen.depot.konto")}
          wert={werte.kontoId}
          onAendern={(w) => aendern("kontoId", w)}
          optionen={[{ wert: KEINER, text: t("neu.vermoegen.depot.keinKonto") }, ...d.konten.map((k) => ({ wert: k.id, text: k.name }))]}
        />
        {werte.vorsorge !== undefined && <Vorsorgefeld wert={werte.vorsorge} onAendern={(z) => aendern("vorsorge", z)} />}
      </Formular>
    </Blatt>
  );
}
