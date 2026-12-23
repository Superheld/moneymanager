// Ein neuer Vertrag: bei wem oder wofür, und wie viel. Turnus, nächster Tag, Konto und Kategorie
// nimmt die App aus den bisherigen Buchungen an und sagt es in einem Satz.

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Vertragsidee, Zahlungsart } from "../../../../application";
import { vertragErstellen, vertragsannahme } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { useNachladen } from "../../bausteine/useNachladen";
import { Blatt } from "../bausteine/Blatt";
import { Betragsfeld, Datumfeld, Formular, Textfeld, useAnnahmen, Wahlfeld } from "../bausteine/Formular";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { useRahmen } from "../bausteine/rahmenKontext";
import { heute } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { Kategoriefeld, KEINE, kuendigungGeaendert, Kuendigungsfelder, Turnusfeld, wahlHolen, type Kuendigungswerte, type Wahl } from "./felder";
import { useKontosatz, type Turnus } from "./teile";

export function VertragNeu({ idee, onSchliessen }: { /** Ein angenommener Vorschlag: sein Name und sein Betrag stehen schon da. */ idee?: Vertragsidee; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { altOeffnen } = useRahmen();
  const { stand, nochmal } = useFrisch(wahlHolen, "wahl", HAENGT_AM_GELD);
  return (
    <Blatt titel={t("neu.vertraege.neu")} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(wahl) =>
          wahl.konten.length === 0 ? (
            <Leer titel={t("neu.konten.leer")} aktion={<Knopf onKlick={() => altOeffnen("konten", "kontenverwaltung")}>{t("neu.konten.leerKnopf")}</Knopf>}>
              {t("neu.vertraege.erstKonto")}
            </Leer>
          ) : (
            <Eingabe wahl={wahl} idee={idee} onFertig={onSchliessen} />
          )
        }
      </Geladenes>
    </Blatt>
  );
}

/** So lange nach dem letzten Buchstaben wird nachgesehen: jede Frage geht über die Leitung. */
const PAUSE_MS = 300;
const ARTEN: readonly Zahlungsart[] = ["ausgabe", "einnahme", "umbuchung"];
const OHNE_KUENDIGUNG: Kuendigungswerte = { seit: "", mindestMonate: "", fristMonate: "", verlaengerungMonate: "", erinnern: "ja" };

function Eingabe({ wahl, idee, onFertig }: { wahl: Wahl; idee?: Vertragsidee; onFertig: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const kontosatz = useKontosatz();
  const [name, setName] = useState(idee?.name ?? "");
  const [gefragt, setGefragt] = useState(name);
  useEffect(() => {
    const uhr = setTimeout(() => setGefragt(name.trim()), PAUSE_MS);
    return () => clearTimeout(uhr);
  }, [name]);
  const vorschlag = idee && gefragt === idee.name ? idee.schluessel : undefined;
  // Behalten, bis die neue Antwort da ist: sonst sprängen die Felder bei jedem Buchstaben.
  const annahme = useNachladen(() => vertragsannahme(gefragt, vorschlag ?? null, heute()), [gefragt, vorschlag], { behalten: true });
  const gilt = annahme.wert;

  const [gewaehlt, setGewaehlt] = useState<{ art?: Zahlungsart; rhythmus?: Turnus }>({});
  const art = gewaehlt.art ?? gilt?.art ?? idee?.art ?? "ausgabe";
  const rhythmus = gewaehlt.rhythmus ?? gilt?.rhythmus ?? "monatlich";
  // Was die Buchungen sagen, gilt nur für die Richtung, in der sie liefen.
  const passt = gilt && (gilt.art ?? art) === art ? gilt : null;
  const vermutet = passt?.betrag ?? (vorschlag && !gilt ? idee?.betrag : undefined);
  const { werte, aendern } = useAnnahmen({
    cent: (vermutet ?? null) as number | null,
    naechste: gilt?.naechste[rhythmus] ?? heute(),
    kontoId: passt?.kontoId ?? wahl.kontoId ?? wahl.konten[0].id,
    nachKontoId: KEINE,
    kategorieId: passt?.kategorieId ?? KEINE,
  });
  const kuendigung = useAnnahmen(OHNE_KUENDIGUNG);
  const konto = (id: string) => wahl.konten.find((k) => k.id === id)?.name;
  const optionen = wahl.konten.map((k) => ({ wert: k.id, text: k.name }));

  const speichern = async () => {
    if (!werte.cent) return t("neu.keinBetrag");
    if (!werte.naechste) return t("neu.vertraege.tagFehlt");
    if (art === "umbuchung" && !werte.nachKontoId) return t("neu.vertraege.nachFehlt");
    // Sonst gälte eine Annahme, die niemand gelesen hat.
    if (annahme.laedt || gefragt !== name.trim()) return t("neu.vertraege.gleich");
    const k = kuendigungGeaendert(OHNE_KUENDIGUNG, kuendigung.werte);
    await vertragErstellen(
      {
        name: gefragt,
        art,
        betrag: Math.abs(werte.cent),
        rhythmus,
        naechste: werte.naechste,
        kontoId: werte.kontoId,
        ...(art === "umbuchung" ? { nachKontoId: werte.nachKontoId } : werte.kategorieId ? { kategorieId: werte.kategorieId } : {}),
        ...(k && art !== "umbuchung" ? { kuendigung: k } : {}),
        ...(vorschlag ? { vorschlag } : {}),
      },
      heute(),
    );
    onFertig();
  };

  return (
    <Formular
      satz={[art !== "ausgabe" && t(`neu.vertraege.art.${art}`), t(`neu.vertraege.turnus.${rhythmus}`), kontosatz(art, konto(werte.kontoId), konto(werte.nachKontoId)), werte.naechste && t("neu.vertraege.naechsteAm", { datum: datum.mitJahr(werte.naechste) })]
        .filter(Boolean)
        .join(", ")}
      onSpeichern={speichern}
      annahmen={
        <>
          <Wahlfeld name={t("neu.vertraege.was")} wert={art} onAendern={(w) => setGewaehlt((g) => ({ ...g, art: w as Zahlungsart }))} optionen={ARTEN.map((a) => ({ wert: a, text: t(`neu.vertraege.art.${a}`) }))} />
          <Turnusfeld wert={rhythmus} onAendern={(w) => setGewaehlt((g) => ({ ...g, rhythmus: w }))} />
          <Datumfeld name={t("neu.vertraege.naechste")} wert={werte.naechste} onAendern={(w) => aendern("naechste", w)} />
          <Wahlfeld name={t("neu.vertraege.konto")} wert={werte.kontoId} onAendern={(w) => aendern("kontoId", w)} optionen={optionen} />
          {art === "umbuchung" ? (
            <Wahlfeld
              name={t("neu.vertraege.nachKonto")}
              wert={werte.nachKontoId}
              onAendern={(w) => aendern("nachKontoId", w)}
              optionen={[...(werte.nachKontoId ? [] : [{ wert: KEINE, text: t("neu.konten.waehlen") }]), ...optionen]}
            />
          ) : (
            <>
              <Kategoriefeld art={art} wert={werte.kategorieId} kategorien={wahl.kategorien} onAendern={(w) => aendern("kategorieId", w)} />
              <Kuendigungsfelder werte={kuendigung.werte} aendern={kuendigung.aendern} />
            </>
          )}
        </>
      }
    >
      <Textfeld name={t("neu.vertraege.beiWem")} wert={name} onAendern={setName} pflicht hoechstens={60} platzhalter={t("neu.vertraege.beispiel")} vorschlaege={wahl.namen} />
      <Betragsfeld name={t("neu.vertraege.betrag")} cent={werte.cent} onAendern={(c) => aendern("cent", c)} pflicht hinweis={vermutet !== undefined && werte.cent === vermutet ? t("neu.vertraege.soVielBisher") : undefined} />
    </Formular>
  );
}
