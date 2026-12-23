// Der Weg in die neue Oberfläche. Ein Knopf und kein Schalter: danach steht man in der
// anderen, und dort (am Handy unter „Mehr") ist der Rückweg.
//
// Kommt man aus der neuen nur für einen Bereich hierher, ist sie schon gewählt und der Weg
// zurück steht über der ganzen Oberfläche; ein zweiter Knopf hier täte nichts.

import { useTranslation } from "react-i18next";
import { Button, Card } from "../bausteine";
import { Stapel } from "../bausteine/Anordnung";
import { oberflaecheWaehlen, useOberflaeche } from "../bausteine/oberflaechenwahl";

export function OberflaecheKarte() {
  const { t } = useTranslation();
  if (useOberflaeche() === "neu") return null;
  return (
    <Card title={t("einstellungen.oberflaeche.titel")}>
      <Stapel>
        <p className="muted" style={{ margin: 0 }}>
          {t("einstellungen.oberflaeche.text")}
        </p>
        <div>
          <Button onClick={() => oberflaecheWaehlen("neu")}>{t("einstellungen.oberflaeche.knopf")}</Button>
        </div>
      </Stapel>
    </Card>
  );
}
