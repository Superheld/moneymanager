// Kategorien aus einer Datei anlegen, die Gegenrichtung zur Ausgabe.
//
// **Erst ansehen, dann anlegen.** Die Datei kommt von woanders: das Blatt sagt, was passieren
// würde, und erst der zweite Tipp lässt es passieren. Angelegt wird nur, was es unter dem Namen
// nicht gibt; geändert wird nichts.
//
// Gewählt wird sie über die Dateiauswahl des Systems: die App bekommt genau diese eine Datei und
// keinen Lesezugriff auf das Dateisystem.

import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Importplan } from "../../../../application";
import { konfigurationImport, konfigurationPlan } from "../../../dienstzugang";
import { Blatt } from "../bausteine/Blatt";
import { Knopf } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Klage, useSchreiben } from "../bausteine/Schreiben";

export function KategorienEinlesen({ onSchliessen }: { onSchliessen: () => void }) {
  const { t } = useTranslation();
  const wahl = useRef<HTMLInputElement>(null);
  const { laeuft, fehler, schreiben } = useSchreiben();
  const [datei, setDatei] = useState<{ readonly name: string; readonly text: string; readonly plan: Importplan } | null>(null);
  const [angelegt, setAngelegt] = useState<number | null>(null);

  const gewaehlt = (f: File | undefined) => {
    // Sonst löst dieselbe Datei beim zweiten Mal kein `change` aus.
    if (wahl.current) wahl.current.value = "";
    if (!f) return;
    setDatei(null);
    setAngelegt(null);
    void schreiben(async () => {
      const text = await f.text();
      setDatei({ name: f.name, text, plan: await konfigurationPlan(text) });
    });
  };
  const uebernehmen = (text: string) =>
    void schreiben(async () => {
      setAngelegt(await konfigurationImport(text));
      setDatei(null);
    });

  const plan = datei?.plan;
  return (
    <Blatt titel={t("neu.einstellungen.einlesen")} onSchliessen={onSchliessen}>
      <p>{t("neu.einstellungen.einlesenText")}</p>
      <input ref={wahl} type="file" accept=".json,application/json" hidden aria-label={t("neu.einstellungen.dateiWaehlen")} onChange={(e) => gewaehlt(e.target.files?.[0])} />
      <Knopf zweit={!!plan} amOrt gesperrt={laeuft} onKlick={() => wahl.current?.click()}>
        {t("neu.einstellungen.dateiWaehlen")}
      </Knopf>
      {plan && (
        <Block titel={datei.name}>
          <p role="status">
            {t("neu.einstellungen.planNeu", { count: plan.neu })}, {t("neu.einstellungen.planDa", { count: plan.vorhanden + plan.abweichend })}
          </p>
          {/* Nur, wo etwas passiert oder auffällt: sonst verdeckten die vielen vorhandenen die neuen. */}
          {plan.befunde.some((b) => b.befund !== "vorhanden") && (
            <Liste dicht>
              {plan.befunde
                .filter((b) => b.befund !== "vorhanden")
                .map((b) => (
                  <Zeile
                    key={`${b.befund}-${b.eltern ?? ""}-${b.name}`}
                    name={b.eltern ? `${b.eltern} › ${b.name}` : b.name}
                    klein={
                      b.befund === "neu"
                        ? t("neu.einstellungen.wirdAngelegt")
                        : t("neu.einstellungen.bleibt", { datei: t(`neu.einstellungen.art.${b.charakter}`), hier: b.charakterImBestand ? t(`neu.einstellungen.art.${b.charakterImBestand}`) : "" })
                    }
                  />
                ))}
            </Liste>
          )}
          {plan.neu > 0 && (
            <Knopf amOrt gesperrt={laeuft} onKlick={() => uebernehmen(datei.text)}>
              {t("neu.einstellungen.planTun", { count: plan.neu })}
            </Knopf>
          )}
        </Block>
      )}
      {angelegt !== null && <p role="status">{t("neu.einstellungen.planFertig", { count: angelegt })}</p>}
      <Klage fehler={fehler} />
    </Blatt>
  );
}
