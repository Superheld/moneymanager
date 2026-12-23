// Das Training, aus den Einstellungen heraus geöffnet. Es ist eine Werkbank für den Rechner und
// hat hier keine eigene Seite: gezeigt wird die vorhandene (`ui/training`), darüber der Weg zurück.
// Den Inhalt reicht `App.tsx` herein, damit die neue Oberfläche keinen Bildschirm der alten kennt.

import { Button } from "@base-ui/react/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { trainingVerlassen } from "./bausteine/verlauf";
import "./neu.css";

export function TrainingBesuch({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="n-besuch">
      <Button type="button" className="n-besuch-zurueck" onClick={trainingVerlassen}>
        ‹ {t("neu.einstellungen.trainingZurueck")}
      </Button>
      <main className="main">{children}</main>
    </div>
  );
}
