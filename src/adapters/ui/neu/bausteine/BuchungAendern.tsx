// Eine Buchung ändern. Was feststeht, steht als Zeile da und nicht als gesperrtes Feld: was die
// Bank gebucht hat, soll man ablesen können. Geschickt wird nur, was sich geändert hat.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Buchungsaenderung, Buchungsbearbeitung, Kategorie } from "../../../../application";
import { buchungAendern, buchungsbearbeitung } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Wahlknoepfe } from "./Bedienung";
import { Blatt } from "./Blatt";
import { BetragMitRichtung, mitKategorien, RICHTUNGEN, useBetrag } from "./Buchungsfelder";
import { Datumfeld, Formular, Textfeld, Wahlfeld } from "./Formular";
import { HAENGT_AN_ALLEM, useFrisch } from "./frisch";
import { Kategorienfeld } from "./Kategorienwahl";
import { Liste, Zeile } from "./Liste";
import { Betrag } from "./Zahlen";
import { Geladenes } from "./Zustaende";

export function BuchungAendern({ id, onSchliessen }: { id: string; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => mitKategorien(buchungsbearbeitung(id)), id, HAENGT_AN_ALLEM);
  return (
    <Blatt titel={t("neu.buchung.aendern")} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {({ da, kategorien }) => (da ? <Eingabe b={da} kategorien={kategorien} onFertig={onSchliessen} /> : <p>{t("neu.buchung.weg")}</p>)}
      </Geladenes>
    </Blatt>
  );
}

function Eingabe({ b, kategorien, onFertig }: { b: Buchungsbearbeitung; kategorien: readonly Kategorie[]; onFertig: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const [notiz, setNotiz] = useState(b.notiz ?? "");
  const [tag, setTag] = useState(b.datum);
  const [kontoId, setKontoId] = useState(b.kontoId);
  const [kategorieId, setKategorieId] = useState(b.kategorieId ?? null);
  const betrag = useBetrag(b.betrag);

  const anDerBank = b.vonDerBank || b.konten.some((k) => k.anDerBank && (k.id === kontoId || k.id === b.kontoId));
  // Beide Seiten einer Umbuchung tragen denselben Betrag, und jede nennt das Konto der anderen.
  const umbuchung = !!b.gegenbuchung;
  const betragFest = anDerBank || umbuchung || !!b.teile;
  const warum = t(anDerBank ? "neu.buchung.sagtDieBank" : umbuchung ? "neu.buchung.sagtDieUmbuchung" : "neu.buchung.sagenDieTeile");

  const speichern = async () => {
    if (!betragFest && !betrag.betrag) return t("neu.keinBetrag");
    if (!tag) return t("neu.buchung.tagFehlt");
    const a: Buchungsaenderung = {
      ...(notiz.trim() !== (b.notiz ?? "") ? { notiz: notiz.trim() } : {}),
      ...(!anDerBank && tag !== b.datum ? { datum: tag } : {}),
      ...(!betragFest && betrag.betrag && betrag.betrag !== b.betrag ? { betrag: betrag.betrag } : {}),
      ...(kontoId !== b.kontoId ? { kontoId } : {}),
      ...(kategorieId !== (b.kategorieId ?? null) ? { kategorieId } : {}),
    };
    if (Object.keys(a).length > 0) await buchungAendern(b.id, a);
    onFertig();
  };

  return (
    <Formular onSpeichern={speichern}>
      <Textfeld name={t("neu.buchung.bezeichnung")} wert={notiz} onAendern={setNotiz} platzhalter={b.sonst} hoechstens={120} />
      {!umbuchung && !b.teile && <Kategorienfeld name={t("neu.buchung.kategorie")} kategorien={kategorien} wert={kategorieId} betrag={b.betrag} onAendern={setKategorieId} />}
      {(betragFest || anDerBank) && (
        <Liste>
          <Zeile name={t("neu.buchung.betrag")} klein={warum} wert={<Betrag cent={b.betrag} vorzeichen />} />
          {anDerBank && <Zeile name={t("neu.buchung.tag")} klein={warum} wert={datum.mitJahr(b.datum)} />}
        </Liste>
      )}
      {!betragFest && (
        <>
          <BetragMitRichtung b={betrag} />
          <Wahlknoepfe name={t("neu.buchung.richtung")} wert={betrag.richtung} onWahl={betrag.waehlen} optionen={RICHTUNGEN.map((r) => ({ wert: r, text: t(`neu.buchung.art.${r}`) }))} />
        </>
      )}
      {!anDerBank && <Datumfeld name={t("neu.buchung.tag")} wert={tag} onAendern={setTag} />}
      {!umbuchung && <Wahlfeld name={t("neu.buchung.konto")} wert={kontoId} onAendern={setKontoId} optionen={b.konten.map((k) => ({ wert: k.id, text: k.name }))} />}
    </Formular>
  );
}
