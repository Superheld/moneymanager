// Der Knopf „Abrufen“ — in Übersicht und Buchungen derselbe.
//
// Mit dem Server läuft der Abruf seit 3c als Auftrag dort (`bankAbrufen` geht über die
// Weiche zum Auftragsclient); der Knopf ist deshalb in beiden Betrieben derselbe. Bis dahin
// stand hier eine gesperrte Form mit dem Hinweis, dass der Abruf über den Server noch kommt.

import { useTranslation } from "react-i18next";
import { Button } from ".";

export function AbrufKnopf({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <Button variant="primary" onClick={onClick}>
      {t("konten.abrufen")}
    </Button>
  );
}
