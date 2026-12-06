// Die Karte „Server“: Adresse eintragen, anmelden, auf die Freigabe warten, einschalten.
//
// **Nichts geschieht von selbst.** Die App fragt den Server nur, wenn jemand auf
// „Anmelden“ oder „Freigabe prüfen“ drückt, und arbeitet erst mit ihm, wenn der Schalter an
// ist — „nach draussen“ ist eine Handlung (`CLAUDE.md`, Tabelle „Was die App nach draussen
// spricht“).
//
// **Der Freigabecode steht gross da, der Befehl darunter**, weil die Freigabe an der
// Kommandozeile des Servers passiert, nicht hier (`server/CLAUDE.md`): wer den Server
// betreibt, vergleicht den Code mit dem, den dieses Gerät zeigt.
//
// Ein Wechsel lädt die Oberfläche neu (`bausteine/neuladen.ts`).

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Serveranschluss } from "../../../application";
import {
  adresseFuerDiesenBau,
  serverAbmelden,
  serverAnmelden,
  serverAnschluss,
  serverBetriebSchalten,
  serverFreigabePruefen,
} from "../../dienstzugang";
import { Button, Card, FormField, Pill } from "../bausteine";
import { Stapel } from "../bausteine/Anordnung";
import { fehlerNachricht } from "../bausteine/einstellungenKontext";
import { oberflaecheNeuLaden } from "../bausteine/neuladen";
import { ServerVerwaltung } from "./ServerVerwaltung";
import { SchalterZeile } from "./VerhaltenKarten";

export function ServerKarte() {
  const { t } = useTranslation();
  const [anschluss, setAnschluss] = useState<Serveranschluss | null | undefined>(undefined);
  const [adresse, setAdresse] = useState("");
  const [name, setName] = useState(() => t("server.geraetenameVorgabe"));
  const [fehler, setFehler] = useState<string | null>(null);
  const [auskunft, setAuskunft] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [kopiert, setKopiert] = useState(false);

  useEffect(() => {
    let lebt = true;
    serverAnschluss().then((a) => lebt && setAnschluss(a), (e: unknown) => lebt && setFehler(fehlerNachricht(t, e)));
    return () => {
      lebt = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- einmal beim Öffnen
  }, []);

  /** Führt eine Handlung aus und zeigt, was schiefging, an dieser Stelle. */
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

  async function anmelden() {
    // Die Prüfung der Adresse VOR dem Netz: eine abgelehnte Adresse soll gar nicht erst
    // angesprochen werden, und der Satz sagt warum.
    const befund = adresseFuerDiesenBau(adresse);
    if (!befund.ok) return setFehler(t(`server.adresseAbgelehnt.${befund.grund}`));
    await tun(async () => setAnschluss(await serverAnmelden(adresse, name)));
  }

  async function pruefen() {
    await tun(async () => {
      const antwort = await serverFreigabePruefen();
      if (antwort === "wartet") return setAuskunft(t("server.nochNicht"));
      setAnschluss(await serverAnschluss());
      setAuskunft(t("server.freigegeben"));
    });
  }

  async function schalten(an: boolean) {
    await tun(async () => {
      await serverBetriebSchalten(an);
      // Erst den Stand nachladen, dann neu laden: bliebe der Schalter bis zum Neuladen auf
      // dem alten Wert, zeigte die Karte etwas, das die Datenbank nicht hat.
      setAnschluss(await serverAnschluss());
      oberflaecheNeuLaden();
    });
  }

  async function abmelden() {
    const warAn = anschluss?.betrieb === true;
    await tun(async () => {
      await serverAbmelden();
      setAnschluss(null);
      // Wer mit dem Server gearbeitet hat, sieht danach wieder den eigenen Bestand.
      if (warAn) oberflaecheNeuLaden();
    });
  }

  const befehl = anschluss?.freigabecode ? `docker exec <container> node server.mjs geraete freigeben ${anschluss.freigabecode}` : "";

  async function kopieren() {
    try {
      await navigator.clipboard.writeText(befehl);
      setKopiert(true);
    } catch {
      // Ohne Zugriff auf die Zwischenablage steht der Befehl trotzdem da und lässt sich markieren.
    }
  }

  return (
    <Card title={t("server.titel")} subtitle={t("server.untertitel")}>
      <Stapel abstand={3}>
        <p className="muted" style={{ margin: 0 }}>
          {t("server.erklaerung")}
        </p>

        {anschluss === undefined ? null : anschluss === null ? (
          <>
            <FormField label={t("server.adresse")} hint={t("server.adresseHinweis")}>
              <input
                className="field"
                value={adresse}
                onChange={(e) => setAdresse(e.target.value)}
                placeholder="https://name.dein-tailnet.ts.net"
                autoCapitalize="off"
                spellCheck={false}
              />
            </FormField>
            <FormField label={t("server.geraetename")}>
              <input className="field" value={name} onChange={(e) => setName(e.target.value)} />
            </FormField>
            <div>
              <Button variant="primary" onClick={anmelden} disabled={laeuft || adresse.trim() === "" || name.trim() === ""}>
                {laeuft ? t("server.anmeldenLaeuft") : t("server.anmelden")}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="muted">
              {t("server.angemeldetBei", { adresse: anschluss.adresse, name: anschluss.geraetename })}
            </div>

            {!anschluss.freigegeben ? (
              <>
                <div>
                  <Pill variant="warn">{t("server.wartetTitel")}</Pill>
                </div>
                <div>
                  <div className="muted">{t("server.codeText")}</div>
                  {/* Gross und in Festbreite: der Betreiber liest ihn vom Bildschirm ab und
                      vergleicht ihn Zeichen für Zeichen mit dem am Server. */}
                  <div
                    data-testid="freigabecode"
                    style={{ fontFamily: "var(--font-mono)", fontSize: "var(--fs-h1)", letterSpacing: "0.1em" }}
                  >
                    {anschluss.freigabecode}
                  </div>
                </div>
                <div>
                  <div className="muted">{t("server.befehlText")}</div>
                  <code data-testid="freigabebefehl" style={{ fontFamily: "var(--font-mono)", overflowWrap: "anywhere" }}>
                    {befehl}
                  </code>
                </div>
                <div style={{ display: "flex", gap: "var(--sp-2)", flexWrap: "wrap" }}>
                  <Button onClick={kopieren}>{kopiert ? t("server.kopiert") : t("server.kopieren")}</Button>
                  <Button variant="primary" onClick={pruefen} disabled={laeuft}>
                    {laeuft ? t("server.pruefenLaeuft") : t("server.pruefen")}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div>
                  <Pill variant="ok">{t("server.freigegeben")}</Pill>
                </div>
                <SchalterZeile
                  titel={t("server.schalter")}
                  text={t("server.schalterText")}
                  an={anschluss.betrieb}
                  aufSchalten={(an) => void schalten(an)}
                />
              </>
            )}

            {/* Nur mit dem Recht `verwalten`, und nur solange die App ohnehin mit dem Server arbeitet. */}
            <ServerVerwaltung aktiv={anschluss.betrieb} />

            <div>
              <Button variant="link" onClick={abmelden} disabled={laeuft}>
                {t("server.abmelden")}
              </Button>
              <div className="muted">{t("server.abmeldenText")}</div>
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
      </Stapel>
    </Card>
  );
}
