// Einen Vermögenswert oder eine Schuld ändern: der Name, dahinter Art und das Übrige, dazu
// „Verkauft" bzw. „Abbezahlt" und Löschen. Geschickt wird nur, was danach anders ist.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Schuldblatt, Vermoegensblatt, Wertblatt } from "../../../../application";
import { schuldAngabenAendern, schuldFuehren, schuldLoeschen, vermoegenswahl, vermoegenswertAngabenAendern, vermoegenswertFuehren, vermoegenswertLoeschen } from "../../../dienstzugang";
import { Blatt } from "../bausteine/Blatt";
import { Formular, Textfeld, useAnnahmen } from "../bausteine/Formular";
import { useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { Rueckfrage } from "../bausteine/Rueckfrage";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { heute } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";
import { Artfeld, KEINER, Verweisfelder, type Schuldart, type Wertart } from "./felder";
import { HAENGT_AN, Vorsorgefeld } from "./teile";

interface Wege {
  readonly onFertig: () => void;
  readonly onEntfernt: () => void;
}

export function VermoegenAendern({ b, onSchliessen, onEntfernt }: { b: Vermoegensblatt; onSchliessen: () => void; onEntfernt: () => void }) {
  const { t } = useTranslation();
  const wege = { onFertig: onSchliessen, onEntfernt };
  return (
    <Blatt titel={t("neu.bearbeiten", { name: b.name })} onSchliessen={onSchliessen}>
      {b.eintrag === "schuld" ? <Schuld b={b} {...wege} /> : <Wert b={b} {...wege} />}
    </Blatt>
  );
}

/** Nur die Felder, die danach anders sind; `null`, wenn keines. */
function anders<T extends object>(neu: T, bisher: T): Partial<T> | null {
  const felder = (Object.keys(neu) as (keyof T)[]).filter((f) => neu[f] !== bisher[f]);
  return felder.length > 0 ? (Object.fromEntries(felder.map((f) => [f, neu[f]])) as Partial<T>) : null;
}

function Wert({ b, onFertig, onEntfernt }: { b: Wertblatt } & Wege) {
  const { t } = useTranslation();
  const bisher = { name: b.name, art: b.art, ...(b.vorsorge === undefined ? {} : { vorsorge: b.vorsorge }) };
  const { werte, aendern } = useAnnahmen<{ name: string; art: Wertart; vorsorge?: boolean }>(bisher);
  const speichern = async () => {
    const aenderung = anders({ ...werte, name: werte.name.trim() }, bisher);
    if (aenderung) await vermoegenswertAngabenAendern(b.id, aenderung);
    onFertig();
  };
  return (
    <Formular
      onSpeichern={speichern}
      satz={[t(`neu.vermoegen.arten.vermoegenswert.${werte.art}`), werte.vorsorge !== undefined && t(werte.vorsorge ? "neu.vermoegen.zurVorsorge" : "neu.vermoegen.nichtVorsorge")].filter(Boolean).join(", ")}
      annahmen={
        <>
          <Artfeld eintrag="vermoegenswert" wert={werte.art} onAendern={(a) => aendern("art", a as Wertart)} />
          {werte.vorsorge !== undefined && <Vorsorgefeld wert={werte.vorsorge} onAendern={(z) => aendern("vorsorge", z)} />}
          <Ende b={b} onFertig={onFertig} onEntfernt={onEntfernt} />
        </>
      }
    >
      <Textfeld name={t("neu.vermoegen.name")} wert={werte.name} onAendern={(w) => aendern("name", w)} pflicht hoechstens={60} />
    </Formular>
  );
}

function Schuld({ b, onFertig, onEntfernt }: { b: Schuldblatt } & Wege) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => vermoegenswahl(b.id, heute()), b.id, HAENGT_AN);
  const bisher = { name: b.name, art: b.art, vertragId: b.vertrag?.id ?? KEINER, gegenstandId: b.wofuer?.id ?? KEINER };
  const { werte, aendern } = useAnnahmen<{ name: string; art: Schuldart; vertragId: string; gegenstandId: string }>(bisher);
  const speichern = async () => {
    const a = anders({ ...werte, name: werte.name.trim() }, bisher);
    if (a) await schuldAngabenAendern(b.id, { ...a, ...(a.vertragId === KEINER ? { vertragId: null } : {}), ...(a.gegenstandId === KEINER ? { gegenstandId: null } : {}) });
    onFertig();
  };
  const vertrag = stand.wert?.vertraege.find((v) => v.id === werte.vertragId)?.name ?? (werte.vertragId === b.vertrag?.id ? b.vertrag.name : undefined);
  return (
    <Formular
      onSpeichern={speichern}
      satz={[t(`neu.vermoegen.arten.schuld.${werte.art}`), vertrag && t("neu.vermoegen.ueberVertrag", { name: vertrag })].filter(Boolean).join(", ")}
      annahmen={
        <>
          <Artfeld eintrag="schuld" wert={werte.art} onAendern={(a) => aendern("art", a as Schuldart)} />
          <Geladenes stand={stand} onNochmal={nochmal}>
            {(wahl) => (
              <Verweisfelder wahl={wahl} vertragId={werte.vertragId} gegenstandId={werte.gegenstandId} onVertrag={(id) => aendern("vertragId", id)} onGegenstand={(id) => aendern("gegenstandId", id)} />
            )}
          </Geladenes>
          <Ende b={b} onFertig={onFertig} onEntfernt={onEntfernt} />
        </>
      }
    >
      <Textfeld name={t("neu.vermoegen.name")} wert={werte.name} onAendern={(w) => aendern("name", w)} pflicht hoechstens={60} />
    </Formular>
  );
}

/** Verkauft oder abbezahlt lässt den Verlauf stehen, Löschen nimmt ihn mit. */
function Ende({ b, onFertig, onEntfernt }: { b: Vermoegensblatt } & Wege) {
  const { t } = useTranslation();
  const [frage, setFrage] = useState<"beenden" | "loeschen" | null>(null);
  const { laeuft, fehler, schreiben } = useSchreiben();
  const [fuehren, loeschen] = b.eintrag === "schuld" ? [schuldFuehren, schuldLoeschen] : [vermoegenswertFuehren, vermoegenswertLoeschen];
  const zu = () => setFrage(null);
  return (
    <>
      <Knopf zweit gesperrt={laeuft} onKlick={() => (b.gefuehrt ? setFrage("beenden") : void schreiben(() => fuehren(b.id, true)).then((ok) => ok && onFertig()))}>
        {t(`neu.vermoegen.${b.gefuehrt ? "beenden" : "dochNoch"}.${b.eintrag}`)}
      </Knopf>
      <Klage fehler={fehler} />
      <Knopf zweit onKlick={() => setFrage("loeschen")}>
        {t("neu.vermoegen.loeschen")}
      </Knopf>
      {frage === "beenden" && (
        <Rueckfrage titel={t(`neu.vermoegen.beendenFrage.${b.eintrag}`, { name: b.name })} knopf={t(`neu.vermoegen.beenden.${b.eintrag}`)} onTun={() => fuehren(b.id, false)} onFertig={onFertig} onSchliessen={zu}>
          <p>{t("neu.vermoegen.beendenFolge")}</p>
        </Rueckfrage>
      )}
      {frage === "loeschen" && (
        <Rueckfrage titel={t("neu.vermoegen.wirklich", { name: b.name })} knopf={t("neu.vermoegen.loeschen")} onTun={() => loeschen(b.id)} onFertig={onEntfernt} onSchliessen={zu}>
          <p>{t(`neu.vermoegen.loeschenFolge.${b.eintrag}`)}</p>
        </Rueckfrage>
      )}
    </>
  );
}
