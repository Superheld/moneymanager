// Der Abschnitt „Server verwalten“ — Zugänge am Server von hier aus freigeben, widerrufen,
// zu Verwaltern machen und Agenten anlegen (`server/CLAUDE.md`, „Server verwalten“).
//
// Er steht IN der Karte „Server“ (Desktop-App) bzw. „Dieses Gerät“ (Fenster), nicht als eigene
// Karte: eine Karte in einer Karte gibt es nicht, und es ist dieselbe Sache — der Server, mit
// dem dieses Gerät arbeitet.
//
// **Er ist nur da, wenn das Gerät `verwalten` darf.** Die App fragt den Server (`ich`) und
// zeigt sonst nichts; ein Gerät ohne das Recht sieht nicht einmal, dass es den Abschnitt gäbe.
// Und die App klopft nicht von selbst an: ist sie nicht gerade mit dem Server unterwegs
// (`aktiv`), bleibt der Abschnitt aus und es geht kein Aufruf hinaus.
//
// **Der Code wird getippt, nicht angetippt.** Die Liste zeigt wartende Geräte mit Namen, aber
// ohne Code: man tippt den Code ein, den das NEUE Gerät anzeigt. Ein Antippen in der Liste
// bestätigte nur, was niemand verglichen hat — und ein fremdes wartendes Gerät hiesse genau so
// wie ein echtes.
//
// **Das Server-Passwort wird je Aktion abgefragt** (Dialog), nie gemerkt: weder im Zustand
// noch im Speicher des Browsers. Es liegt nur so lange im Dialog, wie der Dialog offen ist.
//
// **Produktnummer und PIN stehen in `BankabrufGeheimnisse`**: eintragen und entfernen, nie anzeigen.
//
// **Das Token eines Agenten steht genau einmal da.** Der Server gibt es nur in dieser einen
// Antwort heraus; die Anzeige verschwindet mit „Fertig“, und es gibt keinen Weg, sie wieder
// aufzurufen.

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  verwaltungAgentAnlegen,
  verwaltungFreigeben,
  verwaltungGeraete,
  verwaltungIch,
  verwaltungVerwalterSetzen,
  verwaltungPasskeyZuruecksetzen,
  verwaltungWiderrufen,
  type VerwaltungAgent,
  type VerwaltungIch,
  type VerwaltungZugang,
} from "../../dienstzugang";
import { Button, FormField, Pill } from "../bausteine";
import { Stapel } from "../bausteine/Anordnung";
import { fehlerNachricht } from "../bausteine/einstellungenKontext";
import { Modal } from "../bausteine/Modal";
import { BankabrufGeheimnisse } from "./BankabrufGeheimnisse";
import { TaeglicherAbrufKarte } from "./TaeglicherAbrufKarte";

/** Was nach der Passwortabfrage geschieht. Das Passwort kommt erst im Dialog dazu. */
export interface Passwortfrage {
  readonly titel: string;
  readonly text: string;
  readonly ausfuehren: (passwort: string) => Promise<void>;
}

export function ServerVerwaltung({ aktiv }: { aktiv: boolean }) {
  const { t } = useTranslation();
  const [ich, setIch] = useState<VerwaltungIch | null>(null);
  const [liste, setListe] = useState<VerwaltungZugang[]>([]);
  const [code, setCode] = useState("");
  const [agentName, setAgentName] = useState("");
  const [agent, setAgent] = useState<VerwaltungAgent | null>(null);
  const [frage, setFrage] = useState<Passwortfrage | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [auskunft, setAuskunft] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [kopiert, setKopiert] = useState(false);

  const darf = ich?.rechte.includes("verwalten") === true;

  const laden = useCallback(async () => {
    setListe(await verwaltungGeraete());
  }, []);

  useEffect(() => {
    if (!aktiv) return;
    let lebt = true;
    (async () => {
      try {
        const antwort = await verwaltungIch();
        if (!lebt) return;
        setIch(antwort);
        if (antwort.rechte.includes("verwalten")) await laden();
      } catch {
        // Ein Server, der die Verwaltung nicht kennt, oder keine Verbindung: der Abschnitt
        // bleibt aus. Die Karte darüber meldet eine Störung der Verbindung selbst.
        if (lebt) setIch(null);
      }
    })();
    return () => {
      lebt = false;
    };
  }, [aktiv, laden]);

  /** Eine Handlung, deren Fehler hier erscheinen und danach die Liste neu lädt. */
  async function tun(handlung: () => Promise<void>) {
    setFehler(null);
    setAuskunft(null);
    setLaeuft(true);
    try {
      await handlung();
      await laden();
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
    } finally {
      setLaeuft(false);
    }
  }

  async function freigeben(e: FormEvent) {
    e.preventDefault();
    await tun(async () => {
      const g = await verwaltungFreigeben(code.trim());
      setCode("");
      setAuskunft(t("verwaltung.freigegeben", { name: g.name }));
    });
  }

  function widerrufen(z: VerwaltungZugang) {
    const ausfuehren = async (passwort?: string) => {
      await verwaltungWiderrufen(z.kennung, passwort);
      setAuskunft(t("verwaltung.widerrufen", { name: z.name }));
    };
    // Einen Verwalter zu entziehen verlangt das Passwort, einen anderen Zugang nicht.
    if (z.rechte.includes("verwalten")) {
      setFrage({ titel: t("verwaltung.widerrufenTitel", { name: z.name }), text: t("verwaltung.passwortText"), ausfuehren });
    } else {
      void tun(() => ausfuehren());
    }
  }

  /** Passkeys eines Geräts löschen: es richtet beim nächsten Öffnen neu ein. Immer mit dem Passwort. */
  function passkeyZuruecksetzen(z: VerwaltungZugang) {
    setFrage({
      titel: t("verwaltung.passkeyZuruecksetzenTitel", { name: z.name }),
      text: `${t("verwaltung.passkeyZuruecksetzenText")} ${t("verwaltung.passwortText")}`,
      ausfuehren: async (passwort) => {
        await verwaltungPasskeyZuruecksetzen(z.kennung, passwort);
        setAuskunft(t("verwaltung.passkeyZurueckgesetzt", { name: z.name }));
      },
    });
  }

  function verwalterSetzen(z: VerwaltungZugang, verwalter: boolean) {
    setFrage({
      titel: t(verwalter ? "verwaltung.ernennenTitel" : "verwaltung.entziehenTitel", { name: z.name }),
      text: t("verwaltung.passwortText"),
      ausfuehren: async (passwort) => {
        await verwaltungVerwalterSetzen(z.kennung, verwalter, passwort);
        setAuskunft(t(verwalter ? "verwaltung.ernannt" : "verwaltung.entzogen", { name: z.name }));
      },
    });
  }

  function agentAnlegen(e: FormEvent) {
    e.preventDefault();
    const name = agentName.trim();
    if (name === "") return;
    setFrage({
      titel: t("verwaltung.agentTitel"),
      text: t("verwaltung.passwortText"),
      ausfuehren: async (passwort) => {
        setAgent(await verwaltungAgentAnlegen(name, passwort));
        setAgentName("");
        setKopiert(false);
      },
    });
  }

  async function tokenKopieren() {
    if (!agent) return;
    try {
      await navigator.clipboard.writeText(agent.token);
      setKopiert(true);
    } catch {
      // Ohne Zugriff auf die Zwischenablage steht das Token trotzdem da und lässt sich markieren.
    }
  }

  if (!aktiv || !darf) return null;

  // Nur, was noch gilt: Widerrufene und Verfallene sind erledigt und würden die Liste füllen.
  const sichtbar = liste.filter((z) => z.zustand === "freigegeben" || z.zustand === "wartend");

  return (
    <div className="abschnitt verwaltung" data-testid="server-verwaltung">
      <Stapel abstand={3}>
        <div>
          <strong>{t("verwaltung.titel")}</strong>
          <div className="hinweis">{t("verwaltung.erklaerung")}</div>
        </div>

        {ich && !ich.passwortGesetzt && (
          <div role="status" className="hinweis" data-testid="passwort-fehlt">
            {t("verwaltung.passwortFehlt")}
          </div>
        )}

        <form onSubmit={freigeben}>
          <Stapel abstand={2}>
            <FormField label={t("verwaltung.codeLabel")} hint={t("verwaltung.codeHinweis")}>
              <input
                className="field"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                placeholder="ABC-DEF"
              />
            </FormField>
            <div>
              <Button variant="primary" type="submit" disabled={laeuft || code.trim() === ""}>
                {t("verwaltung.freigeben")}
              </Button>
            </div>
          </Stapel>
        </form>

        <Stapel abstand={2}>
          <strong>{t("verwaltung.geraete")}</strong>
          {sichtbar.length === 0 && <div className="hinweis">{t("verwaltung.keine")}</div>}
          {sichtbar.map((z) => (
            <div key={z.kennung} className="verwaltung-zeile" data-testid={`zugang-${z.kennung}`}>
              <div>
                <div>
                  {z.name} {z.dies && <Pill variant="ok">{t("verwaltung.dieses")}</Pill>}
                </div>
                <div className="hinweis">
                  {z.art === "agent" ? t("verwaltung.artAgent") : t("verwaltung.artGeraet")}
                  {z.zustand === "wartend" ? ` · ${t("verwaltung.wartet")}` : ""}
                  {z.rechte.includes("verwalten") ? ` · ${t("verwaltung.verwalter")}` : ""}
                  {z.passkey === "eingerichtet" || z.passkey === "fehlt" ? ` · ${t(z.passkey === "eingerichtet" ? "verwaltung.passkeyDa" : "verwaltung.passkeyFehlt")}` : ""}
                </div>
              </div>
              <div className="verwaltung-knoepfe">
                {z.art === "geraet" && z.zustand === "freigegeben" && (
                  <Button onClick={() => verwalterSetzen(z, !z.rechte.includes("verwalten"))} disabled={laeuft}>
                    {z.rechte.includes("verwalten") ? t("verwaltung.entziehen") : t("verwaltung.ernennen")}
                  </Button>
                )}
                {z.passkey === "eingerichtet" && z.zustand === "freigegeben" && (
                  <Button onClick={() => passkeyZuruecksetzen(z)} disabled={laeuft}>
                    {t("verwaltung.passkeyZuruecksetzen")}
                  </Button>
                )}
                {!z.dies && (
                  <Button onClick={() => widerrufen(z)} disabled={laeuft}>
                    {t("verwaltung.widerrufenKnopf")}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </Stapel>

        <form onSubmit={agentAnlegen}>
          <Stapel abstand={2}>
            <strong>{t("verwaltung.agent")}</strong>
            <div className="hinweis">{t("verwaltung.agentText")}</div>
            <FormField label={t("verwaltung.agentName")}>
              <input className="field" value={agentName} onChange={(e) => setAgentName(e.target.value)} autoComplete="off" />
            </FormField>
            <div>
              <Button type="submit" disabled={laeuft || agentName.trim() === ""}>
                {t("verwaltung.agentAnlegen")}
              </Button>
            </div>
          </Stapel>
        </form>

        {agent && (
          <Stapel abstand={2}>
            <div role="status" className="hinweis">
              {t("verwaltung.tokenText", { name: agent.name })}
            </div>
            <code data-testid="agenttoken" style={{ fontFamily: "var(--font-mono)", overflowWrap: "anywhere" }}>
              {agent.token}
            </code>
            <div className="verwaltung-knoepfe">
              <Button onClick={tokenKopieren}>{kopiert ? t("verwaltung.kopiert") : t("verwaltung.kopieren")}</Button>
              <Button variant="primary" onClick={() => setAgent(null)}>
                {t("verwaltung.fertig")}
              </Button>
            </div>
          </Stapel>
        )}

        <BankabrufGeheimnisse />

        <TaeglicherAbrufKarte />

        {auskunft && (
          <div role="status" className="hinweis">
            {auskunft}
          </div>
        )}
        {fehler && (
          <div role="alert" className="err">
            {fehler}
          </div>
        )}
      </Stapel>

      {frage && (
        <Passwortdialog
          frage={frage}
          onClose={() => setFrage(null)}
          onErledigt={async () => {
            setFrage(null);
            try {
              await laden();
            } catch (e) {
              setFehler(fehlerNachricht(t, e));
            }
          }}
        />
      )}
    </div>
  );
}

/**
 * Die Abfrage des Server-Passworts. Fehler (falsch, gesperrt) bleiben im Dialog stehen:
 * ein Dialog, der bei „falsch“ zugeht, sähe aus wie ein Erfolg. Das Passwort lebt nur in
 * diesem Zustand und verschwindet mit dem Dialog.
 */
export function Passwortdialog({
  frage,
  onClose,
  onErledigt,
}: {
  frage: Passwortfrage;
  onClose: () => void;
  onErledigt: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [passwort, setPasswort] = useState("");
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  async function bestaetigen() {
    setFehler(null);
    setLaeuft(true);
    try {
      await frage.ausfuehren(passwort);
      await onErledigt();
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
      setLaeuft(false);
    }
  }

  return (
    <Modal
      title={frage.titel}
      onClose={() => !laeuft && onClose()}
      footer={
        <>
          <Button variant="link" onClick={onClose} disabled={laeuft}>
            {t("verwaltung.abbrechen")}
          </Button>
          <Button variant="primary" onClick={bestaetigen} disabled={laeuft || passwort === ""}>
            {laeuft ? t("verwaltung.pruefeLaeuft") : t("verwaltung.bestaetigen")}
          </Button>
        </>
      }
    >
      <Stapel abstand={3}>
        <p className="muted" style={{ margin: 0 }}>
          {frage.text}
        </p>
        <FormField label={t("verwaltung.passwort")}>
          <input
            className="field"
            type="password"
            value={passwort}
            onChange={(e) => setPasswort(e.target.value)}
            autoComplete="off"
            data-erstes-feld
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
