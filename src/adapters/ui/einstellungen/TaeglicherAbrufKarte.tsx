// „Täglicher Abruf“ in „Server verwalten“ (Stufe 3d, `server/zeitplan.ts`): der Schalter des
// Servers, die Uhrzeit (Berlin) und je Bankzugang sein Schalter samt letztem Lauf.
//
// Kein Passwort: die Einstellung vergibt keinen Zugang und öffnet nichts, sie sagt nur, WANN
// der Server mit dem abruft, was der Eigentümer ohnehin hinterlegt hat. Die Uhrzeit ist
// einstellbar, weil eine Bank, die nachts eine Freigabe verlangt, eine Push-Nachricht auslöst:
// dann soll sie zu einer Zeit kommen, zu der man das Handy in der Hand hat.

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { verwaltungZeitplan, verwaltungZeitplanSetzen, type VerwaltungZeitplan } from "../../dienstzugang";
import { Button, FormField, Pill } from "../bausteine";
import { Stapel } from "../bausteine/Anordnung";
import { fehlerNachricht, useDatum } from "../bausteine/einstellungenKontext";
import { Kaestchen } from "../bausteine/Kaestchen";

export function TaeglicherAbrufKarte() {
  const { t } = useTranslation();
  const datum = useDatum();
  const [stand, setStand] = useState<VerwaltungZeitplan | null>(null);
  const [uhrzeit, setUhrzeit] = useState("");
  const [fehler, setFehler] = useState<string | null>(null);

  const uebernehmen = useCallback((z: VerwaltungZeitplan) => {
    // Ein Server, der die Aktion nicht kennt (älter als diese App), antwortet ohne diese Felder.
    setStand({ ...z, zugaenge: Array.isArray(z.zugaenge) ? z.zugaenge : [] });
    setUhrzeit(typeof z.uhrzeit === "string" ? z.uhrzeit : "");
  }, []);

  useEffect(() => {
    verwaltungZeitplan()
      .then(uebernehmen)
      .catch((e) => setFehler(fehlerNachricht(t, e)));
  }, [t, uebernehmen]);

  async function setzen(neu: Parameters<typeof verwaltungZeitplanSetzen>[0]) {
    setFehler(null);
    try {
      uebernehmen(await verwaltungZeitplanSetzen(neu));
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
    }
  }

  const uhrzeitGueltig = /^([01]\d|2[0-3]):[0-5]\d$/.test(uhrzeit);

  return (
    <Stapel abstand={3}>
      <h3 style={{ margin: 0 }}>{t("taeglicherAbruf.titel")}</h3>
      <p className="muted" style={{ margin: 0 }}>
        {t("taeglicherAbruf.erklaerung")}
      </p>
      {stand && (
        <>
          <Kaestchen an={stand.an} aufAendern={(an) => void setzen({ an })} label={t("taeglicherAbruf.schalter")}>
            {t("taeglicherAbruf.schalter")} · {stand.an ? t("taeglicherAbruf.schalterAn") : t("taeglicherAbruf.schalterAus")}
          </Kaestchen>
          {stand.produktnummerFehlt && (
            <div role="status" className="hinweis">
              {t("taeglicherAbruf.produktnummerFehlt")}
            </div>
          )}
          <FormField label={t("taeglicherAbruf.uhrzeit")} hint={uhrzeitGueltig ? undefined : t("taeglicherAbruf.uhrzeitUngueltig")}>
            <input className="field" type="time" value={uhrzeit} onChange={(e) => setUhrzeit(e.target.value)} />
          </FormField>
          <div>
            <Button onClick={() => void setzen({ uhrzeit })} disabled={!uhrzeitGueltig || uhrzeit === stand.uhrzeit}>
              {t("taeglicherAbruf.uhrzeitSetzen")}
            </Button>
          </div>
          {stand.zugaenge.length === 0 && <div className="muted">{t("taeglicherAbruf.keineZugaenge")}</div>}
          {stand.zugaenge.map((z) => (
            <div key={z.zugangId} className="verwaltung-zeile" data-testid={`taeglich-${z.zugangId}`}>
              <div>
                <Kaestchen
                  an={z.taeglich}
                  aufAendern={(taeglich) => void setzen({ zugang: z.zugangId, taeglich })}
                  label={`${z.bezeichnung} · ${t("taeglicherAbruf.spalte")}`}
                >
                  {z.bezeichnung} · {z.taeglich ? t("taeglicherAbruf.an") : t("taeglicherAbruf.aus")}
                </Kaestchen>
                <div className="hinweis">
                  {z.ergebnis ? (
                    <>
                      <Pill variant={z.ergebnis === "ok" ? "ok" : undefined}>{t(`taeglicherAbruf.ergebnis.${z.ergebnis}`)}</Pill>{" "}
                      {z.laufAm && t("taeglicherAbruf.laufAm", { datum: datum.mitJahr(z.laufAm) })}
                      {z.fehler && <> · {t(`fehler.${z.fehler}`)}</>}
                    </>
                  ) : (
                    t("taeglicherAbruf.nochNie")
                  )}
                </div>
              </div>
            </div>
          ))}
        </>
      )}
      {fehler && (
        <div role="alert" className="err">
          {fehler}
        </div>
      )}
    </Stapel>
  );
}
