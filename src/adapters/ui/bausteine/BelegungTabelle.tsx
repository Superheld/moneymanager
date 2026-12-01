// Die Belegung EINES Kontos als Tabelle: jeder Anspruch (und, wenn es nicht reicht, was
// davon gedeckt ist), darunter Stand, gebunden und frei.
//
// Drei Bereiche zeigen das: der Kontoauszug für das gewählte Konto (`kontoauszug/BelegungKarte`),
// die Rücklagen für alle Konten mit einer Rücklage (`ruecklagen/GeldJeKontoKarte`) und die
// Budgets für alle Konten mit einem Budget (`budgets/BudgetbelegungKarte`). Ohne
// Karte drumherum, weil die beiden letzten mehrere davon in EINE Karte setzen — eine
// Karte in einer Karte gibt es nicht. Gerechnet wird nichts; die Zahlen kommen aus der
// Kontobelegung.
//
// **Die Tabelle sagt selbst, wenn sich Rücklagen und Budgets ein Konto teilen** — mit
// Texten aus ihrem eigenen Namensraum (`konten.belegung.*`), nicht aus dem eines der
// beiden Bereiche. So steht an allen drei Stellen derselbe Satz, und der Bereich
// Rücklagen muss dafür weder einen Text noch einen Use-Case der Budgets kennen: er reicht
// durch, was die Belegung ihm mitgibt (`arten`, `hinweis`).

import { useTranslation } from "react-i18next";
import type { Anspruchsart, Belegungshinweis, Belegungsposten, Kontobelegung } from "../../../application";
import { DataTable } from "./DataTable";
import { useGeld } from "./einstellungenKontext";
import { geldFarbe } from "./geldFarbe";

export function BelegungTabelle({
  belegung,
  namen,
  arten,
  hinweis,
}: {
  belegung: Kontobelegung;
  namen: ReadonlyMap<string, string>;
  /** Was jeder Anspruch ist (`Belegungssicht.arten`) — gezeigt nur auf einem geteilten Konto. */
  arten?: ReadonlyMap<string, Anspruchsart>;
  /** Was zu diesem Konto dazugesagt werden muss (`Belegungssicht.hinweise`). */
  hinweis?: Belegungshinweis;
}) {
  const { t } = useTranslation();
  const geld = useGeld();
  const unterdeckt = belegung.anteil < 1;
  const geteilt = hinweis?.geteilt;

  return (
    <>
      <DataTable
        columns={[
          {
            key: "name",
            label: t("konten.belegung.spalteWofuer"),
            // Die Art steht nur da, wo beide vorkommen: auf einem Konto mit lauter
            // Rücklagen sagte sie an jeder Zeile dasselbe.
            render: (p: Belegungsposten) => {
              const art = geteilt ? arten?.get(p.id) : undefined;
              return (
                <>
                  {namen.get(p.id) ?? p.id}
                  {art && <span className="muted"> · {t(`konten.belegung.art.${art}`)}</span>}
                </>
              );
            },
          },
          {
            key: "betrag",
            label: `${t("konten.belegung.spalteAnspruch")} ${geld.symbol}`,
            align: "right",
            render: (p: Belegungsposten) => geld.format(p.betrag),
          },
          // Die Spalte „gedeckt" nur, wenn sie etwas anderes sagt als die davor.
          ...(unterdeckt
            ? [
                {
                  key: "gedeckt",
                  label: `${t("konten.belegung.spalteGedeckt")} ${geld.symbol}`,
                  align: "right" as const,
                  render: (p: Belegungsposten) => geld.format(p.gedeckt),
                },
              ]
            : []),
        ]}
        rows={[...belegung.posten]}
      />
      <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--sp-5)", marginTop: "var(--sp-3)", flexWrap: "wrap" }}>
        <span className="muted">
          {t("konten.belegung.stand")} <b className="num">{geld.formatMitSymbol(belegung.stand)}</b>
        </span>
        <span className="muted">
          {t("konten.belegung.gebunden")} <b className="num">{geld.formatMitSymbol(belegung.gebunden)}</b>
        </span>
        <span className="muted">
          {t("konten.belegung.frei")}{" "}
          <b className="num" style={{ color: geldFarbe(belegung.frei) }}>{geld.formatMitSymbol(belegung.frei)}</b>
        </span>
      </div>
      {/* Eine EINSCHRÄNKUNG: sie sagt, dass die Zahlen oben nicht vollständig gedeckt sind
          und wie verteilt wurde. Deshalb offen und nicht eingeklappt. */}
      {unterdeckt && (
        <p className="muted" style={{ fontSize: "var(--fs-sm)", marginBottom: 0 }}>
          {t("konten.belegung.unterdeckt", {
            betrag: geld.formatMitSymbol(-belegung.frei),
            prozent: Math.round(belegung.anteil * 100),
          })}
        </p>
      )}
      {/* Warum hier niemand den ganzen Kontostand für sich hat — eine Einschränkung, die
          beide Bereiche an derselben Stelle gleich lesen sollen. */}
      {geteilt && (
        <p className="muted" style={{ fontSize: "var(--fs-sm)", marginBottom: 0 }}>
          {t("konten.belegung.geteilt", {
            ruecklagen: geld.formatMitSymbol(geteilt.ruecklagen),
            budgets: geld.formatMitSymbol(geteilt.budgets),
          })}
        </p>
      )}
      {hinweis?.tagesstand && (
        <p className="muted" style={{ fontSize: "var(--fs-sm)", marginBottom: 0 }}>{t("konten.belegung.tagesstand")}</p>
      )}
    </>
  );
}
