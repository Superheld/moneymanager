// Die Personen im Haushalt: anlegen, ändern, löschen.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Person } from "../../../../application";
import { personAnlegen, personLoeschen, stammdaten } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Blatt } from "../bausteine/Blatt";
import { Datumfeld, Formular, Textfeld } from "../bausteine/Formular";
import { useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { Liste, Zeile } from "../bausteine/Liste";
import { Rueckfrage } from "../bausteine/Rueckfrage";
import { Geladenes } from "../bausteine/Zustaende";

export function Personen({ onSchliessen }: { onSchliessen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const { stand, nochmal } = useFrisch(async () => (await stammdaten()).personen, "personen", { bereiche: ["stammdaten"] });
  const [offen, setOffen] = useState<Person | "neu" | null>(null);
  return (
    <Blatt titel={t("neu.einstellungen.personen")} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(personen) => (
          <Liste leer={t("neu.einstellungen.person.leer")}>
            {personen.map((p) => (
              <Zeile key={p.id} name={p.name} klein={[p.rolle, p.geburtsdatum && datum.mitJahr(p.geburtsdatum)].filter(Boolean).join(", ") || undefined} weiter={t("neu.aendern")} onKlick={() => setOffen(p)} />
            ))}
          </Liste>
        )}
      </Geladenes>
      <Knopf onKlick={() => setOffen("neu")}>{t("neu.einstellungen.person.neu")}</Knopf>
      {offen && <PersonForm p={offen === "neu" ? null : offen} onSchliessen={() => setOffen(null)} />}
    </Blatt>
  );
}

function PersonForm({ p, onSchliessen }: { p: Person | null; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(p?.name ?? "");
  const [rolle, setRolle] = useState(p?.rolle ?? "");
  const [geburtsdatum, setGeburtsdatum] = useState(p?.geburtsdatum ?? "");
  const [loeschen, setLoeschen] = useState(false);
  return (
    <Blatt titel={p ? t("neu.einstellungen.person.aendern", { name: p.name }) : t("neu.einstellungen.person.neu")} onSchliessen={onSchliessen}>
      <Formular
        onSpeichern={async () => {
          await personAnlegen({ name, rolle, geburtsdatum }, p?.id);
          onSchliessen();
        }}
      >
        <Textfeld name={t("neu.einstellungen.name")} wert={name} onAendern={setName} pflicht />
        <Textfeld name={t("neu.einstellungen.person.rolle")} wert={rolle} onAendern={setRolle} />
        <Datumfeld name={t("neu.einstellungen.person.geburtsdatum")} wert={geburtsdatum} onAendern={setGeburtsdatum} />
      </Formular>
      {p && (
        <Knopf zweit onKlick={() => setLoeschen(true)}>
          {t("neu.einstellungen.person.loeschen")}
        </Knopf>
      )}
      {p && loeschen && (
        <Rueckfrage
          titel={t("neu.einstellungen.loeschenTitel", { name: p.name })}
          knopf={t("neu.einstellungen.person.loeschen")}
          onTun={() => personLoeschen(p.id)}
          onFertig={onSchliessen}
          onSchliessen={() => setLoeschen(false)}
        >
          <p>{t("neu.einstellungen.person.loeschenText")}</p>
        </Rueckfrage>
      )}
    </Blatt>
  );
}
