// Die alte Oberfläche, aus der neuen heraus für einen Bereich geöffnet, den es dort noch
// nicht gibt. Die Wahl des Geräts bleibt die neue; darüber steht der Weg zurück, denn sonst
// führte er nur über die Einstellungen.

import { Button } from "@base-ui/react/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { altVerlassen } from "./bausteine/verlauf";
import "./neu.css";

export function AlterBesuch({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="n-besuch">
      <Button type="button" className="n-besuch-zurueck" onClick={altVerlassen}>
        ‹ {t("neu.zurNeuen")}
      </Button>
      {children}
    </div>
  );
}
