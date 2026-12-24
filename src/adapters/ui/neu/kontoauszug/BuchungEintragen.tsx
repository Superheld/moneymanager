// „Buchung eintragen": was keine Bank meldet, vor allem Bares. Ausgabe, Einnahme oder Umbuchung
// zwischen eigenen Konten. Tag und Konto nimmt die App an und sagt es in einem Satz.
//
// Zur Wahl stehen nur Konten ohne Bankzugang: eine Zeile von Hand neben denen der Bank fiele beim
// nächsten Abgleich als Fehler auf. Für ein Geldabheben ist die Bankzeile schon da; aus ihrem Blatt
// wird mit „War nur eine Umbuchung" eine Umbuchung aufs Bargeldkonto.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Benannt, Kategorie } from "../../../../application";
import { buchungErfassen, eintragskonten, umbuchungErfassen } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Wahlknoepfe } from "../bausteine/Bedienung";
import { Blatt } from "../bausteine/Blatt";
import { BetragMitRichtung, mitKategorien, RICHTUNGEN, useBetrag, type Richtungswort } from "../bausteine/Buchungsfelder";
import { Betragsfeld, Datumfeld, Formular, Textfeld, Wahlfeld } from "../bausteine/Formular";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Kategorienfeld } from "../bausteine/Kategorienwahl";
import { heute } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";

export function BuchungEintragen({ kontoId, onSchliessen }: { /** Von diesem Konto aus geöffnet. */ kontoId?: string; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => mitKategorien(eintragskonten()), "wahl", HAENGT_AM_GELD);
  return (
    <Blatt titel={t("neu.konten.eintragen")} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {({ da: konten, kategorien }) =>
          konten.length === 0 ? (
            <Leer titel={t("neu.buchung.nurBankkonten")}>{t("neu.buchung.nurBankkontenText")}</Leer>
          ) : (
            <Eingabe konten={konten} kategorien={kategorien} kontoId={kontoId} onFertig={onSchliessen} />
          )
        }
      </Geladenes>
    </Blatt>
  );
}

function Eingabe({ konten, kategorien, kontoId, onFertig }: { konten: readonly Benannt[]; kategorien: readonly Kategorie[]; kontoId?: string; onFertig: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const betrag = useBetrag();
  const [umbuchung, setUmbuchung] = useState(false);
  const [notiz, setNotiz] = useState("");
  const [kategorieId, setKategorieId] = useState<string | null>(null);
  const [tag, setTag] = useState(heute());
  const [von, setVon] = useState((konten.find((k) => k.id === kontoId) ?? konten[0]).id);
  const [nach, setNach] = useState(konten.find((k) => k.id !== von)?.id ?? "");
  const name = (id: string) => konten.find((k) => k.id === id)?.name ?? "";
  const optionen = konten.map((k) => ({ wert: k.id, text: k.name }));
  const art = umbuchung ? "umbuchung" : betrag.richtung;
  // Eine Umbuchung braucht zwei Konten.
  const arten: readonly (Richtungswort | "umbuchung")[] = konten.length > 1 ? [...RICHTUNGEN, "umbuchung"] : RICHTUNGEN;

  const speichern = async () => {
    if (!betrag.betrag || !betrag.hoehe) return t("neu.keinBetrag");
    if (!tag) return t("neu.buchung.tagFehlt");
    if (umbuchung) {
      await umbuchungErfassen({ vonKontoId: von, nachKontoId: nach, datum: tag, betrag: betrag.hoehe, notiz });
    } else {
      const kategorie = kategorien.find((k) => k.id === kategorieId);
      await buchungErfassen({
        kontoId: von,
        datum: tag,
        betrag: betrag.betrag,
        // Ohne Kategorie sagt die Richtung, was es war, wie beim Import.
        charakter: kategorie?.defaultCharakter ?? (betrag.richtung === "ausgabe" ? "Aufwand" : "Ertrag"),
        ...(kategorieId ? { kategorieId } : {}),
        notiz,
      });
    }
    onFertig();
  };

  const waehlen = (a: Richtungswort | "umbuchung") => {
    setUmbuchung(a === "umbuchung");
    if (a !== "umbuchung") betrag.waehlen(a);
  };
  const bezeichnung = <Textfeld name={t(umbuchung ? "neu.buchung.bezeichnung" : "neu.buchung.wofuerName")} wert={notiz} onAendern={setNotiz} hoechstens={120} />;
  const tagfeld = <Datumfeld name={t("neu.buchung.tag")} wert={tag} onAendern={setTag} />;
  const wann = tag === heute() ? t("neu.buchung.heute") : tag && datum.mitJahr(tag);

  return (
    <Formular
      onSpeichern={speichern}
      satz={[wann, !umbuchung && t(betrag.richtung === "ausgabe" ? "neu.buchung.vomKonto" : "neu.buchung.aufsKonto", { konto: name(von) })].filter(Boolean).join(", ")}
      annahmen={
        umbuchung ? (
          <>
            {tagfeld}
            {bezeichnung}
          </>
        ) : (
          <>
            {tagfeld}
            <Wahlfeld name={t("neu.buchung.konto")} wert={von} onAendern={setVon} optionen={optionen} />
          </>
        )
      }
    >
      <Wahlknoepfe name={t("neu.buchung.richtung")} wert={art} onWahl={waehlen} optionen={arten.map((a) => ({ wert: a, text: t(`neu.buchung.art.${a}`) }))} />
      {umbuchung ? (
        <>
          <Betragsfeld name={t("neu.buchung.betrag")} cent={betrag.hoehe} onAendern={(c) => betrag.setHoehe(c === null ? null : Math.abs(c))} pflicht />
          <Wahlfeld name={t("neu.buchung.vonKonto")} wert={von} onAendern={setVon} optionen={optionen} />
          <Wahlfeld name={t("neu.buchung.nachKonto")} wert={nach} onAendern={setNach} optionen={optionen} />
        </>
      ) : (
        <>
          <BetragMitRichtung b={betrag} />
          {bezeichnung}
          <Kategorienfeld
            name={t("neu.buchung.kategorie")}
            kategorien={kategorien}
            wert={kategorieId}
            betrag={betrag.richtung === "ausgabe" ? -1 : 1}
            onAendern={(id) => {
              setKategorieId(id);
              betrag.kategorieGewaehlt(kategorien.find((k) => k.id === id));
            }}
          />
        </>
      )}
    </Formular>
  );
}
