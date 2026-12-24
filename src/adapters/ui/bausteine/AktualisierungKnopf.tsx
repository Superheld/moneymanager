// Der Knopf, der erscheint, wenn eine neuere Fassung bereitliegt.
//
// Er steht unten in der Leiste der Navigation. Ein Banner über dem Inhalt sagte dasselbe,
// unterbräche dabei aber etwas. In der schmalen Leiste bleibt von ihm das Icon mit `title`:
// ein Update, von dem niemand erfährt, ist keines.
//
// **Wenn nichts bereitliegt, rendert er nichts.** Kein Haken, kein „Sie sind aktuell", kein
// Platzhalter, der Raum reserviert. Die überwiegende Mehrheit aller Starts ist genau dieser
// Fall, und in ihm soll sich die Oberfläche nicht verändern.

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Aktualisierung } from "../../../application";
import { Icon } from "./Icon";
import { aktualisierungInstallieren, aktualisierungSuchen } from "../../dienstzugang";
import { Button as BaseButton } from "@base-ui/react/button";

export function AktualisierungKnopf() {
  const { t } = useTranslation();
  const [bereit, setBereit] = useState<Aktualisierung | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(false);

  useEffect(() => {
    // Einmal beim Start. Kein Intervall: wer die App offen lässt, bekommt das Update beim
    // nächsten Start — ein Knopf, der mitten im Eintippen erscheint, wäre eine Störung
    // ohne Gegenwert.
    let lebt = true;
    aktualisierungSuchen().then((a) => {
      if (lebt) setBereit(a);
    });
    return () => {
      lebt = false;
    };
  }, []);

  if (!bereit) return null;

  async function installieren() {
    setLaeuft(true);
    setFehler(false);
    try {
      // Kehrt im Erfolgsfall nicht zurück — die App startet neu.
      await aktualisierungInstallieren();
    } catch {
      // Hier hat jemand geklickt und wartet. Ein stiller Fehlschlag hinterliesse einen
      // Knopf, der nichts tut.
      setFehler(true);
      setLaeuft(false);
    }
  }

  return (
    <div className="aktualisierung">
      {/* Das Icon steht VOR dem Text und bleibt in der schmalen Leiste — dort
          faellt die Beschriftung weg (`.lbl`), und ohne Icon bliebe ein leerer Knopf.
          Der `title` traegt den Satz dann allein. */}
      <BaseButton
        className="aktualisierungbtn"
        onClick={installieren}
        disabled={laeuft}
        // Er sperrt sich selbst, sobald er gedrückt ist — der Fokus soll dabei stehen bleiben.
        focusableWhenDisabled
        aria-busy={laeuft || undefined}
        title={
          laeuft
            ? t("shell.aktualisierungLaeuft")
            : t("shell.aktualisierungBereit", { version: bereit.version })
        }
      >
        <Icon name="import" groesse={13} />
        <span className="lbl">
          {laeuft
            ? t("shell.aktualisierungLaeuft")
            : t("shell.aktualisierungBereit", { version: bereit.version })}
        </span>
      </BaseButton>
      {fehler && <div className="aktualisierungfehler">{t("shell.aktualisierungFehler")}</div>}
    </div>
  );
}
