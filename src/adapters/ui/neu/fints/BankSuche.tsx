// Die Bank suchen statt Bankleitzahl und Adresse abzutippen. Gesucht wird in der mitgelieferten
// Liste (`bankenSuchen`: Name, Ort, Bankleitzahl, IBAN), also ohne etwas nach draussen zu fragen.
// Mechanik von Base UI `Combobox`; gefiltert hat schon die Suche (`filter={null}`).

import { Combobox } from "@base-ui/react/combobox";
import { useTranslation } from "react-i18next";
import { bankenSuchen, type Bankeintrag } from "../../../fints/bankenliste";
import { useAngefasst } from "../bausteine/angefasst";

const anzeige = (b: Bankeintrag) => `${b.name}, ${b.ort}`;

export function BankSuche({ banken, eingabe, onEingabe, gewaehlt, onWahl }: { banken: readonly Bankeintrag[]; eingabe: string; onEingabe: (text: string) => void; gewaehlt: Bankeintrag | null; onWahl: (b: Bankeintrag | null) => void }) {
  const { t } = useTranslation();
  const angefasst = useAngefasst();
  return (
    <Combobox.Root
      items={bankenSuchen(banken, eingabe)}
      filter={null}
      inputValue={eingabe}
      onInputValueChange={(text) => {
        if (text !== eingabe) angefasst();
        onEingabe(text);
      }}
      value={gewaehlt}
      onValueChange={onWahl}
      itemToStringLabel={anzeige}
      autoHighlight
      isItemEqualToValue={(a, b) => a.blz === b.blz}
    >
      <div className="n-feld">
        <span className="n-feld-name">{t("neu.bank.bank")}</span>
        <Combobox.Input aria-label={t("neu.bank.bank")} placeholder={t("neu.bank.bankPlatzhalter")} />
      </div>
      <Combobox.Portal>
        <Combobox.Positioner className="vorschlag-positioner" sideOffset={4} align="start">
          <Combobox.Popup className="vorschlagsliste">
            <Combobox.List>
              {(b: Bankeintrag) => (
                <Combobox.Item key={b.blz} value={b} className="vorschlag n-treffer">
                  {b.name}
                  <small>
                    {b.ort}, {b.blz}
                  </small>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
