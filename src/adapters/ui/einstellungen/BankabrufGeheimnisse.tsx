// „Bankabruf auf dem Server“: die Produktnummer und die PIN je Bankzugang hinterlegen
// (Stufe 3b, `server/CLAUDE.md`). Ein Teil von „Server verwalten“ und nur da, wo auch der
// zu sehen ist (Recht `verwalten`).
//
// **Der Wert geht genau einmal hin und kommt nie zurück.** Die Oberfläche kennt nur „hinterlegt
// seit …“ oder „fehlt“; ein Wert steht in KEINEM State dieser Komponente, sondern im
// Eingabefeld des Dialogs, und der Dialog gibt ihn mit dem Senden frei: das Feld wird
// geleert, ob das Senden gelang oder nicht, und mit dem Dialog verschwindet der Zustand. Das
// Feld ist ein Passwortfeld ohne Autofill, damit weder der Browser noch ein Passwortmanager
// den Wert behält.
//
// **Das Server-Passwort steht im selben Dialog**, wie bei jeder heiklen Aktion der
// Verwaltung (Setzen UND Entfernen): ein gestohlenes, entsperrtes Handy darf weder die PIN
// gegen eine eigene tauschen noch den Abruf lahmlegen.

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  bankzugaenge,
  verwaltungGeheimnisse,
  verwaltungPinLoeschen,
  verwaltungPinSetzen,
  verwaltungProduktnummerLoeschen,
  verwaltungProduktnummerSetzen,
  type VerwaltungGeheimnisse,
} from "../../dienstzugang";
import { Button, FormField, Pill } from "../bausteine";
import { Stapel } from "../bausteine/Anordnung";
import { fehlerNachricht, useDatum } from "../bausteine/einstellungenKontext";
import { Modal } from "../bausteine/Modal";

interface Zugang {
  readonly id: string;
  readonly bezeichnung: string;
}

/** Was der Dialog tut. Der Wert und das Passwort kommen erst im Dialog dazu. */
interface Handlung {
  readonly titel: string;
  readonly text: string;
  /** Beschriftung des Wertfeldes; ohne sie fragt der Dialog nur das Passwort (Entfernen). */
  readonly wertFeld?: string;
  readonly ausfuehren: (wert: string, passwort: string) => Promise<VerwaltungGeheimnisse>;
  readonly erledigt: string;
}

export function BankabrufGeheimnisse() {
  const { t } = useTranslation();
  const datum = useDatum();
  const [auskunft, setAuskunft] = useState<VerwaltungGeheimnisse | null>(null);
  const [zugaenge, setZugaenge] = useState<Zugang[]>([]);
  const [handlung, setHandlung] = useState<Handlung | null>(null);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);

  const laden = useCallback(async () => {
    setFehler(null);
    try {
      const a = await verwaltungGeheimnisse();
      setAuskunft({ produktnummerSeit: a.produktnummerSeit ?? null, pins: Array.isArray(a.pins) ? a.pins : [] });
      // Ein Server ohne Bankzugänge (oder ein Fehler dort) lässt die Liste leer; die Produktnummer geht trotzdem.
      const z = await bankzugaenge().catch(() => []);
      setZugaenge(Array.isArray(z) ? z.map((x) => ({ id: x.id, bezeichnung: x.bezeichnung })) : []);
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
    }
  }, [t]);

  useEffect(() => {
    void laden();
  }, [laden]);

  const seit = (iso: string) => t("verwaltung.bank.hinterlegtSeit", { datum: datum.mitJahr(iso) });
  const pinSeit = (id: string) => auskunft?.pins.find((p) => p.zugang === id)?.seit ?? null;

  function eintragen(art: "produktnummer" | "pin", zugang?: Zugang) {
    setMeldung(null);
    if (art === "produktnummer") {
      setHandlung({
        titel: t("verwaltung.bank.produktnummerTitel"),
        text: t("verwaltung.bank.produktnummerText"),
        wertFeld: t("verwaltung.bank.produktnummer"),
        ausfuehren: (wert, passwort) => verwaltungProduktnummerSetzen(wert, passwort),
        erledigt: t("verwaltung.bank.produktnummerGesetzt"),
      });
    } else if (zugang) {
      setHandlung({
        titel: t("verwaltung.bank.pinTitel", { name: zugang.bezeichnung }),
        text: t("verwaltung.bank.pinText"),
        wertFeld: t("verwaltung.bank.pin"),
        ausfuehren: (wert, passwort) => verwaltungPinSetzen(zugang.id, wert, passwort),
        erledigt: t("verwaltung.bank.pinGesetzt", { name: zugang.bezeichnung }),
      });
    }
  }

  function entfernen(art: "produktnummer" | "pin", zugang?: Zugang) {
    setMeldung(null);
    if (art === "produktnummer") {
      setHandlung({
        titel: t("verwaltung.bank.produktnummerEntfernenTitel"),
        text: t("verwaltung.passwortText"),
        ausfuehren: (_wert, passwort) => verwaltungProduktnummerLoeschen(passwort),
        erledigt: t("verwaltung.bank.produktnummerEntfernt"),
      });
    } else if (zugang) {
      setHandlung({
        titel: t("verwaltung.bank.pinEntfernenTitel", { name: zugang.bezeichnung }),
        text: t("verwaltung.passwortText"),
        ausfuehren: (_wert, passwort) => verwaltungPinLoeschen(zugang.id, passwort),
        erledigt: t("verwaltung.bank.pinEntfernt", { name: zugang.bezeichnung }),
      });
    }
  }

  const nummerSeit = auskunft?.produktnummerSeit ?? null;

  return (
    <Stapel abstand={2}>
      <strong>{t("verwaltung.bank.titel")}</strong>
      <div className="hinweis">{t("verwaltung.bank.erklaerung")}</div>

      <div className="verwaltung-zeile" data-testid="geheimnis-produktnummer">
        <div>
          <div>{t("verwaltung.bank.produktnummer")}</div>
          <div className="hinweis">
            {nummerSeit ? <Pill variant="ok">{seit(nummerSeit)}</Pill> : <Pill>{t("verwaltung.bank.fehlt")}</Pill>}
          </div>
        </div>
        <div className="verwaltung-knoepfe">
          <Button onClick={() => eintragen("produktnummer")}>
            {nummerSeit ? t("verwaltung.bank.ersetzen") : t("verwaltung.bank.eintragen")}
          </Button>
          {nummerSeit && <Button onClick={() => entfernen("produktnummer")}>{t("verwaltung.bank.entfernen")}</Button>}
        </div>
      </div>

      {zugaenge.length === 0 && <div className="hinweis">{t("verwaltung.bank.keineZugaenge")}</div>}
      {zugaenge.map((z) => {
        const s = pinSeit(z.id);
        return (
          <div key={z.id} className="verwaltung-zeile" data-testid={`geheimnis-pin-${z.id}`}>
            <div>
              <div>
                {z.bezeichnung} · {t("verwaltung.bank.pin")}
              </div>
              <div className="hinweis">{s ? <Pill variant="ok">{seit(s)}</Pill> : <Pill>{t("verwaltung.bank.fehlt")}</Pill>}</div>
            </div>
            <div className="verwaltung-knoepfe">
              <Button onClick={() => eintragen("pin", z)}>{s ? t("verwaltung.bank.ersetzen") : t("verwaltung.bank.hinterlegen")}</Button>
              {s && <Button onClick={() => entfernen("pin", z)}>{t("verwaltung.bank.entfernen")}</Button>}
            </div>
          </div>
        );
      })}

      {meldung && (
        <div role="status" className="hinweis">
          {meldung}
        </div>
      )}
      {fehler && (
        <div role="alert" className="err">
          {fehler}
        </div>
      )}

      {handlung && (
        <GeheimnisDialog
          handlung={handlung}
          onClose={() => setHandlung(null)}
          onErledigt={(neu) => {
            setAuskunft({ produktnummerSeit: neu.produktnummerSeit ?? null, pins: Array.isArray(neu.pins) ? neu.pins : [] });
            setMeldung(handlung.erledigt);
            setHandlung(null);
          }}
        />
      )}
    </Stapel>
  );
}

/**
 * Wert und Server-Passwort in EINEM Dialog. Beide Felder sind lokaler Zustand dieses
 * Dialogs: sie werden nach dem Senden geleert (auch bei einem Fehler, damit nichts in einem
 * Feld stehen bleibt, das gleich wieder offen ist) und verschwinden mit dem Dialog.
 */
function GeheimnisDialog({
  handlung,
  onClose,
  onErledigt,
}: {
  handlung: Handlung;
  onClose: () => void;
  onErledigt: (neu: VerwaltungGeheimnisse) => void;
}) {
  const { t } = useTranslation();
  const [wert, setWert] = useState("");
  const [passwort, setPasswort] = useState("");
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const braucheWert = handlung.wertFeld !== undefined;

  async function senden() {
    setFehler(null);
    setLaeuft(true);
    const gesendet = { wert, passwort };
    setWert("");
    setPasswort("");
    try {
      onErledigt(await handlung.ausfuehren(gesendet.wert, gesendet.passwort));
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
      setLaeuft(false);
    }
  }

  return (
    <Modal
      title={handlung.titel}
      onClose={() => !laeuft && onClose()}
      footer={
        <>
          <Button variant="link" onClick={onClose} disabled={laeuft}>
            {t("verwaltung.abbrechen")}
          </Button>
          <Button variant="primary" onClick={senden} disabled={laeuft || passwort === "" || (braucheWert && wert === "")}>
            {laeuft ? t("verwaltung.pruefeLaeuft") : t("verwaltung.bestaetigen")}
          </Button>
        </>
      }
    >
      <Stapel abstand={3}>
        <p className="muted" style={{ margin: 0 }}>
          {handlung.text}
        </p>
        {braucheWert && (
          <FormField label={handlung.wertFeld!}>
            <input
              className="field"
              type="password"
              value={wert}
              onChange={(e) => setWert(e.target.value)}
              autoComplete="new-password"
              autoCapitalize="off"
              spellCheck={false}
              data-erstes-feld
            />
          </FormField>
        )}
        <FormField label={t("verwaltung.passwort")}>
          <input
            className="field"
            type="password"
            value={passwort}
            onChange={(e) => setPasswort(e.target.value)}
            autoComplete="new-password"
            data-erstes-feld={braucheWert ? undefined : true}
          />
        </FormField>
        {fehler && (
          <div role="alert" className="err">
            {fehler}
          </div>
        )}
      </Stapel>
    </Modal>
  );
}
