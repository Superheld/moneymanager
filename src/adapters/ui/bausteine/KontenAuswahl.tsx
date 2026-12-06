// KontenAuswahl — der Knopf „Konten" an der Seite eines Bereichs und der Dialog dahinter:
// welche Konten benutzt dieser Bereich?
//
// **Kein zweites Feld.** Der Dialog schreibt die Kontoklasse, dieselbe wie das
// Auswahlfeld in der Kontenverwaltung (`application/konten/kontenbereich.ts`). Er steht
// hier, weil man die Frage dort stellt, wo man die Antwort braucht: im Bereich Rücklagen
// fragt man sich, welche Konten Rücklagenkonten sind, nicht in der Kontenverwaltung.
//
// **Ein Konto gehört zu genau einem Bereich** — deshalb steht an jeder Zeile, wozu das
// Konto bisher gehört, und sobald sich etwas ändert, wozu danach. Ohne das nähme ein Haken
// hier ein Konto still aus den liquiden Mitteln.
//
// Ein Baustein, weil zwei Bereiche ihn benutzen (Rücklagen, Vermögen für die Vorsorge).
// Sein Namensraum ist sein eigener (`kontenauswahl.*`).

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Bereichskonto, Kontenbereich } from "../../../application";
import { bereichskontenLaden, bereichskontenSetzen } from "../../dienstzugang";
import { Button } from "./Button";
import { Kaestchen } from "./Kaestchen";
import { Modal } from "./Modal";
import { fehlerNachricht } from "./einstellungenKontext";

export function KontenAuswahl({
  bereich,
  onGeaendert,
}: {
  bereich: Kontenbereich;
  /** Nach dem Speichern: der Bereich rechnet neu. */
  onGeaendert: () => Promise<void> | void;
}) {
  const { t } = useTranslation();
  /** `null`: zu. Sonst die Konten, wie sie beim Öffnen standen. */
  const [konten, setKonten] = useState<readonly Bereichskonto[] | null>(null);
  const [gewaehlt, setGewaehlt] = useState<ReadonlySet<string>>(new Set());
  const [fehler, setFehler] = useState("");

  async function oeffnen() {
    const liste = await bereichskontenLaden(bereich);
    setGewaehlt(new Set(liste.filter((k) => k.gehoertDazu).map((k) => k.id)));
    setFehler("");
    setKonten(liste);
  }

  async function speichern() {
    try {
      await bereichskontenSetzen(bereich, [...gewaehlt]);
      setKonten(null);
      await onGeaendert();
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
    }
  }

  const klasse = (k: string) => t(`einstellungen.konto.klasse.${k}`);

  return (
    <>
      <Button onClick={() => void oeffnen()}>{t(`kontenauswahl.knopf.${bereich}`)}</Button>
      {konten && (
        <Modal
          title={t(`kontenauswahl.titel.${bereich}`)}
          subtitle={t(`kontenauswahl.untertitel.${bereich}`)}
          onClose={() => setKonten(null)}
          footer={
            <>
              <Button variant="primary" onClick={() => void speichern()}>{t("kontenauswahl.speichern")}</Button>
              <Button variant="link" onClick={() => setKonten(null)}>{t("kontenauswahl.abbrechen")}</Button>
              {fehler && <span className="err">{fehler}</span>}
            </>
          }
        >
          <p className="muted" style={{ fontSize: "var(--fs-sm)", margin: "0 0 var(--sp-3)" }}>{t("kontenauswahl.hinweis")}</p>
          {konten.length === 0 && <div className="muted">{t("kontenauswahl.leer")}</div>}
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--sp-2)" }}>
            {konten.map((k) => {
              const an = gewaehlt.has(k.id);
              const geaendert = an !== k.gehoertDazu;
              return (
                <Kaestchen
                  key={k.id}
                  an={an}
                  oben
                  aufAendern={(neu) => {
                    const s = new Set(gewaehlt);
                    if (neu) s.add(k.id);
                    else s.delete(k.id);
                    setGewaehlt(s);
                  }}
                >
                  <span style={{ fontWeight: "var(--fw-semi)" }}>{k.bezeichnung}</span>
                  <span className="muted" style={{ display: "block", fontSize: "var(--fs-2xs)" }}>
                    {t("kontenauswahl.bisher", { klasse: klasse(k.klasse) })}
                    {geaendert && ` · ${t("kontenauswahl.danach", { klasse: klasse(an ? bereich : "liquide") })}`}
                  </span>
                </Kaestchen>
              );
            })}
          </div>
        </Modal>
      )}
    </>
  );
}
