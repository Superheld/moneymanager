// Die Kategorien als Baum: anlegen, umbenennen, woanders einhängen, löschen, und als Datei
// weitergeben oder einlesen. Training und Erkennung haben hier nichts zu suchen.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Charakter, Kategorie } from "../../../../application";
import { kategorieAendern, kategorieAnlegen, kategorieLoeschen, kategorienliste, standardkategorienAnlegen } from "../../../dienstzugang";
import { Aufklapper } from "../bausteine/Bedienung";
import { Blatt } from "../bausteine/Blatt";
import { Formular, Textfeld, useAnnahmen, Wahlfeld } from "../bausteine/Formular";
import { useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { Liste, Zeile } from "../bausteine/Liste";
import { Rueckfrage } from "../bausteine/Rueckfrage";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { Ausfuhr } from "./Ausfuhr";
import { KategorienEinlesen } from "./KategorienEinlesen";
import { betriebsart } from "./teile";

const ARTEN: readonly Charakter[] = ["Aufwand", "Ertrag", "Umschichtung"];

interface Ast {
  readonly k: Kategorie;
  readonly tiefe: number;
}

/** Eine Kategorie und alles, was unter ihr hängt, in Lesereihenfolge. */
function zweig(alle: readonly Kategorie[], k: Kategorie, tiefe = 0): Ast[] {
  return [{ k, tiefe }, ...alle.filter((c) => c.elternId === k.id).flatMap((c) => zweig(alle, c, tiefe + 1))];
}

/** Eine, deren Oberkategorie es nicht gibt, steht oben: sonst sähe man sie nie wieder. */
function baum(alle: readonly Kategorie[]): Ast[] {
  const ids = new Set(alle.map((k) => k.id));
  return alle.filter((k) => !k.elternId || !ids.has(k.elternId)).flatMap((k) => zweig(alle, k));
}

export function Kategorienbaum({ onSchliessen }: { onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(kategorienliste, "kategorien", { bereiche: ["kategorien"] });
  const [offen, setOffen] = useState<Kategorie | "neu" | null>(null);
  const [datei, setDatei] = useState<"ausgeben" | "einlesen" | null>(null);
  const standard = useSchreiben();
  const neu = <Knopf onKlick={() => setOffen("neu")}>{t("neu.einstellungen.kategorieNeu")}</Knopf>;
  return (
    <Blatt titel={t("neu.einstellungen.kategorien")} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(alle) => (
          <>
            {alle.length === 0 ? (
              <Leer
                titel={t("neu.einstellungen.keineKategorien")}
                aktion={
                  <>
                    <Knopf amOrt gesperrt={standard.laeuft} onKlick={() => void standard.schreiben(standardkategorienAnlegen)}>
                      {t("neu.einstellungen.standard")}
                    </Knopf>
                    <Klage fehler={standard.fehler} />
                  </>
                }
              />
            ) : (
              <>
                {/* Über der Liste: darunter fände man ihn erst nach dem ganzen Baum. */}
                {neu}
                <Liste dicht>
                  {baum(alle).map(({ k, tiefe }) => (
                    <Zeile key={k.id} name={k.name} tiefe={tiefe} weiter={t("neu.aendern")} onKlick={() => setOffen(k)} />
                  ))}
                </Liste>
              </>
            )}
            {alle.length === 0 && neu}
            <Aufklapper text={t("neu.einstellungen.kategorienWeitergeben")}>
              <Liste>
                {/* Die Vorschau hat keinen Ort, an den sie eine Datei schreiben könnte. */}
                {alle.length > 0 && betriebsart() !== "vorschau" && <Zeile name={t("neu.einstellungen.kategorienDatei")} weiter={t("neu.oeffnen")} onKlick={() => setDatei("ausgeben")} />}
                <Zeile name={t("neu.einstellungen.einlesen")} weiter={t("neu.oeffnen")} onKlick={() => setDatei("einlesen")} />
              </Liste>
            </Aufklapper>
            {offen && <KategorieForm k={offen === "neu" ? null : offen} alle={alle} onSchliessen={() => setOffen(null)} />}
          </>
        )}
      </Geladenes>
      {datei === "ausgeben" && <Ausfuhr was="konfiguration" onSchliessen={() => setDatei(null)} />}
      {datei === "einlesen" && <KategorienEinlesen onSchliessen={() => setDatei(null)} />}
    </Blatt>
  );
}

const OBEN = "";

function KategorieForm({ k, alle, onSchliessen }: { k: Kategorie | null; alle: readonly Kategorie[]; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(k?.name ?? "");
  const [eltern, setEltern] = useState(k?.elternId ?? OBEN);
  const [loeschen, setLoeschen] = useState(false);
  // Eine neue zählt wie die, unter der sie hängt; eine vorhandene behält, was sie ist.
  const { werte, aendern } = useAnnahmen({ art: k?.defaultCharakter ?? alle.find((x) => x.id === eltern)?.defaultCharakter ?? "Aufwand" });
  // Unter sich selbst kann sie nicht hängen.
  const eigene = new Set(k ? zweig(alle, k).map((a) => a.k.id) : []);
  const vorherEltern = k?.elternId ?? OBEN;

  const speichern = async () => {
    if (!name.trim()) return t("neu.fehlt");
    if (k) {
      const a = {
        ...(name.trim() !== k.name ? { name } : {}),
        ...(eltern !== vorherEltern ? { elternId: eltern || null } : {}),
        ...(werte.art !== k.defaultCharakter ? { charakter: werte.art } : {}),
      };
      if (Object.keys(a).length > 0) await kategorieAendern(k.id, a);
    } else {
      await kategorieAnlegen({ name, elternId: eltern || undefined, defaultCharakter: werte.art });
    }
    onSchliessen();
  };

  return (
    <Blatt titel={k ? t("neu.einstellungen.kategorieAendern", { name: k.name }) : t("neu.einstellungen.kategorieNeu")} onSchliessen={onSchliessen}>
      <Formular
        satz={t(`neu.einstellungen.zaehlt.${werte.art}`)}
        annahmen={
          <Wahlfeld
            name={t("neu.einstellungen.zaehltAls")}
            wert={werte.art}
            optionen={ARTEN.map((a) => ({ wert: a, text: t(`neu.einstellungen.art.${a}`) }))}
            onAendern={(a) => aendern("art", a as Charakter)}
          />
        }
        onSpeichern={speichern}
      >
        <Textfeld name={t("neu.einstellungen.name")} wert={name} onAendern={setName} pflicht hoechstens={60} />
        <Wahlfeld
          name={t("neu.einstellungen.gehoertZu")}
          wert={eltern}
          optionen={[
            { wert: OBEN, text: t("neu.einstellungen.zuKeiner") },
            ...baum(alle)
              .filter((a) => !eigene.has(a.k.id))
              .map((a) => ({ wert: a.k.id, text: `${"– ".repeat(a.tiefe)}${a.k.name}` })),
          ]}
          onAendern={setEltern}
        />
      </Formular>
      {k && (
        <Knopf zweit onKlick={() => setLoeschen(true)}>
          {t("neu.einstellungen.kategorieLoeschen")}
        </Knopf>
      )}
      {k && loeschen && (
        <Rueckfrage
          titel={t("neu.einstellungen.loeschenTitel", { name: k.name })}
          knopf={t("neu.einstellungen.kategorieLoeschen")}
          onTun={() => kategorieLoeschen(k.id)}
          onFertig={onSchliessen}
          onSchliessen={() => setLoeschen(false)}
        >
          {/* Was die Fremdschlüssel tun: SET NULL an Buchung, Vertrag, Rücklage und Unterkategorie,
              CASCADE am Budget; an einer aufgeteilten Buchung hält der Schlüssel das Löschen auf. */}
          <p>{t("neu.einstellungen.kategorieLoeschenText")}</p>
          {eigene.size > 1 && <p>{t("neu.einstellungen.kategorieLoeschenKinder")}</p>}
          <p className="n-leise">{t("neu.einstellungen.kategorieLoeschenGeteilt")}</p>
        </Rueckfrage>
      )}
    </Blatt>
  );
}
