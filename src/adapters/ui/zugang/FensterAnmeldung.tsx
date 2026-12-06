// Das Startbild des Fensters, solange dieser Browser nicht freigegeben ist: „Dieses Gerät anmelden“.
//
// Es ersetzt im Fenster den Sperrbildschirm der Desktop-App. Eine Passphrase gibt es dort
// nicht: der Server ist mit seiner Schlüsseldatei offen, und dieses Gerät weist sich mit
// einem Cookie aus, das der Server setzt und das kein Skript der Seite lesen kann. Was
// stattdessen zählt, ist die Freigabe am Server — an der Kommandozeile des Betreibers,
// nicht hier (`server/CLAUDE.md`): wer sie vergibt, vergleicht den Code mit dem, den dieses
// Gerät zeigt.
//
// **Nichts geschieht von selbst.** „Freigabe prüfen“ fragt auf Druck nach; es gibt keine
// Nachfrage im Hintergrund. Der Code geht beim Neuladen verloren (der Server nennt ihn nur
// einmal); dann meldet man sich neu an, und das alte, wartende Gerät verfällt nach einer Stunde.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Card, FormField } from "../bausteine";
import { fehlerNachricht } from "../bausteine/einstellungenKontext";
import { fensterAnmelden, fensterFreigabePruefen } from "../../dienstzugang";

/**
 * Ein Name für dieses Gerät, grob aus dem User-Agent; der Nutzer ändert ihn. Die Namen sind
 * Produktnamen und nicht übersetzt. Ohne Treffer gibt `vorgabe` den Namen.
 */
export function geraetenameVorschlag(userAgent: string, vorgabe: string): string {
  if (/iPhone/.test(userAgent)) return "iPhone";
  if (/iPad/.test(userAgent)) return "iPad";
  if (/Android/.test(userAgent)) return "Android";
  if (/Macintosh|Mac OS X/.test(userAgent)) return "Mac";
  if (/Windows/.test(userAgent)) return "Windows";
  if (/Linux|X11/.test(userAgent)) return "Linux";
  return vorgabe;
}

export function FensterAnmeldung({ onFreigegeben }: { onFreigegeben: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(() =>
    geraetenameVorschlag(typeof navigator === "undefined" ? "" : navigator.userAgent, t("fenster.geraetenameVorgabe")),
  );
  const [code, setCode] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [auskunft, setAuskunft] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [kopiert, setKopiert] = useState(false);

  async function tun(handlung: () => Promise<void>) {
    setFehler(null);
    setAuskunft(null);
    setLaeuft(true);
    try {
      await handlung();
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
    } finally {
      setLaeuft(false);
    }
  }

  const anmelden = () => tun(async () => setCode((await fensterAnmelden(name)).freigabecode));

  const pruefen = () =>
    tun(async () => {
      if ((await fensterFreigabePruefen()) === "freigegeben") return onFreigegeben();
      setAuskunft(t("server.nochNicht"));
    });

  const befehl = code ? `docker exec <container> node server.mjs geraete freigeben ${code}` : "";

  async function kopieren() {
    try {
      await navigator.clipboard.writeText(befehl);
      setKopiert(true);
    } catch {
      // Ohne Zugriff auf die Zwischenablage (kein sicherer Kontext) steht der Befehl trotzdem da und lässt sich markieren.
    }
  }

  return (
    <div className="zugang-buehne">
      <Card title={t("fenster.titel")} floating style={{ maxWidth: "34rem", width: "100%" }}>
        <div className="zugang-inhalt">
          {code === null ? (
            <>
              <p>{t("fenster.text")}</p>
              <FormField label={t("fenster.geraetename")}>
                <input className="field" value={name} onChange={(e) => setName(e.target.value)} />
              </FormField>
              <Button variant="primary" onClick={anmelden} disabled={laeuft || name.trim() === ""}>
                {laeuft ? t("server.anmeldenLaeuft") : t("server.anmelden")}
              </Button>
            </>
          ) : (
            <>
              <p>{t("server.codeText")}</p>
              {/* Gross und in Festbreite: der Betreiber vergleicht ihn Zeichen für Zeichen. */}
              <div
                data-testid="freigabecode"
                style={{ fontFamily: "var(--font-mono)", fontSize: "var(--fs-h1)", letterSpacing: "0.1em" }}
              >
                {code}
              </div>
              <div className="muted">{t("server.befehlText")}</div>
              <code data-testid="freigabebefehl" style={{ fontFamily: "var(--font-mono)", overflowWrap: "anywhere" }}>
                {befehl}
              </code>
              <div style={{ display: "flex", gap: "var(--sp-2)", flexWrap: "wrap" }}>
                <Button onClick={kopieren}>{kopiert ? t("server.kopiert") : t("server.kopieren")}</Button>
                <Button variant="primary" onClick={pruefen} disabled={laeuft}>
                  {laeuft ? t("server.pruefenLaeuft") : t("server.pruefen")}
                </Button>
              </div>
            </>
          )}
          {auskunft && (
            <div role="status" className="muted">
              {auskunft}
            </div>
          )}
          {fehler && (
            <div role="alert" className="err">
              {fehler}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
