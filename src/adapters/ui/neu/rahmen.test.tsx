/** @vitest-environment jsdom */
// Der Rahmen der neuen Oberfläche: Navigation, Zurück, Laden beim Besuch, das Blatt mit der
// Tastatur, die vier Formen und das Blatt neben der Liste. Mit eigener Registrierung, damit die
// Tests nicht an Bereichen hängen, die erst noch gebaut werden.
//
// jsdom rechnet kein Layout: dass ein Wisch die Seite wechselt, prüft hier ein gesetztes
// `scrollLeft`; wie es sich anfühlt, zeigt nur der Browser.

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../../../i18n/i18n";
import { useNachladen } from "../bausteine/useNachladen";
import { BEREICHE, type Bereichseintrag } from "./bereiche";
import { Blatt } from "./bausteine/Blatt";
import { ABFRAGEN } from "./bausteine/form";
import { Formular, Textfeld } from "./bausteine/Formular";
import { Knopf } from "./bausteine/Knopf";
import { Liste, Zeile } from "./bausteine/Liste";
import { useRahmen } from "./bausteine/rahmenKontext";
import { Geladenes } from "./bausteine/Zustaende";
import { gehe } from "./bausteine/verlauf";
import { NeueOberflaeche } from "./NeueOberflaeche";

const t = (k: string, w: Record<string, unknown> = {}) => String(i18n.t(k, w));
const laden = { stand: vi.fn(async () => "Stand geladen"), details: vi.fn(async () => "Details geladen") };

function Stand() {
  const [offen, setOffen] = useState(false);
  const [innen, setInnen] = useState(false);
  return (
    <>
      <Geladenes stand={useNachladen(laden.stand, [])}>{(w) => <p>{w}</p>}</Geladenes>
      <Knopf onKlick={() => setOffen(true)}>Auf</Knopf>
      {offen && (
        <Blatt titel="Kesselmann" onSchliessen={() => setOffen(false)} onBearbeiten={() => setInnen(true)}>
          <p>Inhalt</p>
          {innen && (
            <Blatt titel="Innen" onSchliessen={() => setInnen(false)}>
              <input aria-label="Feld" />
            </Blatt>
          )}
        </Blatt>
      )}
    </>
  );
}
const Details = () => <Geladenes stand={useNachladen(laden.details, [])}>{(w) => <p>{w}</p>}</Geladenes>;
function Konten() {
  const { angabe, angabeSetzen, oeffnen, altOeffnen } = useRahmen();
  return (
    <>
      <p>Konto {angabe ?? "keins"}</p>
      <Knopf onKlick={() => oeffnen("uebersicht", { seite: "details" })}>Zu den Details</Knopf>
      <Knopf onKlick={() => angabeSetzen("k2")}>Anderes Konto</Knopf>
      <Knopf onKlick={() => altOeffnen("konten", "kontenverwaltung")}>Ändern</Knopf>
    </>
  );
}

// Die echten Namen und Plätze, aber ohne die gebauten Seiten: die prüfen ihre eigenen Tests.
const LEER: readonly Bereichseintrag[] = BEREICHE.map((b) => ({ ...b, Marke: undefined, seiten: b.seiten.map(({ id, name }) => ({ id, name })) }));
const PROBE: readonly Bereichseintrag[] = LEER.map((b) =>
  b.id === "uebersicht"
    ? { ...b, seiten: [{ ...b.seiten[0], Seite: Stand }, { ...b.seiten[1], Seite: Details }] }
    : b.id === "konten"
      ? { ...b, Marke: () => <>7</>, seiten: [{ ...b.seiten[0], Seite: Konten }] }
      : b,
);

const alterScreen = vi.fn();
const zeichne = () =>
  render(
    <StrictMode>
      <NeueOberflaeche sperren={() => {}} onAlterScreen={alterScreen} bereiche={PROBE} />
    </StrictMode>,
  );
const titel = () => screen.getByRole("heading", { level: 1 }).textContent;
const nav = () => within(screen.getByRole("navigation", { name: t("neu.bereiche") }));
const mehrOeffnen = (u: ReturnType<typeof userEvent.setup>) => u.click(screen.getByRole("button", { name: t("neu.mehr") }));
const zurueck = async () => {
  // Erst was die Oberfläche selbst noch nachzieht, dann der Druck auf „Zurück".
  await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  await act(async () => {
    window.history.back();
    await new Promise((r) => setTimeout(r, 20));
  });
};

beforeEach(async () => {
  laden.stand.mockClear();
  laden.details.mockClear();
  alterScreen.mockClear();
  // Der Ort lebt in der History und damit über die Tests hinweg.
  act(() => gehe({ bereich: "uebersicht" }));
  await new Promise((r) => setTimeout(r, 20));
});
afterEach(() => vi.unstubAllGlobals());

describe("Navigation", () => {
  it("wechselt über die Fussleiste und markiert den Bereich", async () => {
    const u = userEvent.setup();
    zeichne();
    expect(nav().getAllByRole("button").map((b) => b.textContent)).toEqual(["uebersicht", "vertraege", "budgets", "ruecklagen", "vorsorge"].map((b) => t(`neu.bereich.${b}`)));
    await u.click(nav().getByRole("button", { name: t("neu.bereich.budgets") }));
    expect(titel()).toBe(t("neu.bereich.budgets"));
    expect(nav().getByRole("button", { name: t("neu.bereich.budgets") })).toHaveAttribute("aria-current", "page");
  });

  it("führt über „Mehr“ in die übrigen, dort mit dem Pfeil zur Übersicht", async () => {
    const u = userEvent.setup();
    zeichne();
    expect(screen.queryByRole("button", { name: t("neu.zurUebersicht") })).toBeNull();
    await mehrOeffnen(u);
    const blatt = within(screen.getByRole("dialog"));
    for (const b of ["aufgaben", "konten", "vermoegen", "analyse", "einstellungen"]) expect(blatt.getByText(t(`neu.bereich.${b}`))).toBeInTheDocument();
    // Die Marke steht im Eintrag.
    await u.click(blatt.getByRole("button", { name: new RegExp(`${t("neu.bereich.konten")}.*7`) }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(titel()).toBe(t("neu.bereich.konten"));
    await u.click(screen.getByRole("button", { name: t("neu.zurUebersicht") }));
    await waitFor(() => expect(titel()).toBe(t("neu.bereich.uebersicht")));
  });

  it("öffnet einen Bereich mit Angabe und auf einer bestimmten Seite", async () => {
    const u = userEvent.setup();
    zeichne();
    act(() => gehe({ bereich: "konten", angabe: "k1" }));
    expect(screen.getByText("Konto k1")).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: "Zu den Details" }));
    expect(screen.getByRole("tab", { name: t("neu.seite.details") })).toHaveAttribute("aria-selected", "true");
    await zurueck();
    expect(screen.getByText("Konto k1")).toBeInTheDocument();
  });

  it("wechselt die Angabe, ohne dem Zurück-Knopf einen Schritt hinzuzufügen", async () => {
    const u = userEvent.setup();
    zeichne();
    act(() => gehe({ bereich: "konten", angabe: "k1" }));
    await u.click(screen.getByRole("button", { name: "Anderes Konto" }));
    expect(screen.getByText("Konto k2")).toBeInTheDocument();
    await zurueck();
    expect(titel()).toBe(t("neu.bereich.uebersicht"));
  });

  it("öffnet die alte Oberfläche auf dem Bildschirm, den ein Bereich nennt", async () => {
    const u = userEvent.setup();
    zeichne();
    act(() => gehe({ bereich: "konten" }));
    await u.click(screen.getByRole("button", { name: "Ändern" }));
    expect(alterScreen).toHaveBeenCalledWith("kontenverwaltung");
    await zurueck();
  });

  it("sagt, was es noch nicht gibt, und öffnet denselben Bereich in der alten Oberfläche", async () => {
    const u = userEvent.setup();
    zeichne();
    await u.click(nav().getByRole("button", { name: t("neu.bereich.vorsorge") }));
    expect(screen.getAllByText(t("neu.nochNicht.titel"))).toHaveLength(1);
    // Ohne eine gebaute Seite gibt es auch keine Seitenwahl.
    expect(screen.queryByRole("tab")).toBeNull();
    await u.click(screen.getByRole("button", { name: t("neu.nochNicht.knopf") }));
    expect(alterScreen).toHaveBeenCalledWith("vermoegen");
  });
});

describe("Seiten", () => {
  it("laden erst beim Besuch und bleiben danach stehen", async () => {
    const u = userEvent.setup();
    zeichne();
    expect(await screen.findByText("Stand geladen")).toBeInTheDocument();
    expect(laden.details).not.toHaveBeenCalled();
    const vorher = laden.stand.mock.calls.length;

    await u.click(screen.getByRole("tab", { name: t("neu.seite.details") }));
    expect(await screen.findByText("Details geladen")).toBeInTheDocument();
    await u.click(screen.getByRole("tab", { name: t("neu.seite.stand") }));
    // Die erste Seite wurde nicht neu aufgebaut: ihre Scrollstelle bleibt, und sie fragt nicht neu.
    expect(laden.stand.mock.calls.length).toBe(vorher);
  });

  it("ein Wisch wählt die Seite, und die andere liegt ausserhalb von Fokus und Vorlesen", async () => {
    zeichne();
    const wisch = screen.getByRole("main");
    Object.defineProperty(wisch, "clientWidth", { value: 390 });
    fireEvent.pointerDown(wisch);
    wisch.scrollLeft = 120;
    fireEvent.scroll(wisch);
    expect(laden.details).not.toHaveBeenCalled();
    wisch.scrollLeft = 390;
    fireEvent.scroll(wisch);
    expect(screen.getByRole("tab", { name: t("neu.seite.details") })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("Details geladen")).toBeInTheDocument();
    expect(screen.getByText("Stand geladen").closest(".n-seite")).toHaveAttribute("inert");
  });
});

describe("Blatt und Zurück", () => {
  it("nimmt den Fokus, schliesst mit Escape und gibt ihn zurück", async () => {
    const u = userEvent.setup();
    zeichne();
    await u.click(screen.getByRole("button", { name: "Auf" }));
    const blatt = screen.getByRole("dialog", { name: "Kesselmann" });
    await waitFor(() => expect(blatt).toHaveFocus());
    await u.tab();
    expect(screen.getByRole("button", { name: t("neu.bearbeiten", { name: "Kesselmann" }) })).toHaveFocus();
    await u.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "Auf" })).toHaveFocus());
  });

  it("Escape schliesst nur das obere von zweien, das ins erste Feld fokussiert", async () => {
    const u = userEvent.setup();
    zeichne();
    await u.click(screen.getByRole("button", { name: "Auf" }));
    await u.click(screen.getByRole("button", { name: t("neu.bearbeiten", { name: "Kesselmann" }) }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Feld" })).toHaveFocus());
    await u.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Innen" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Kesselmann" })).toBeInTheDocument();
  });

  it("„Zurück“ führt erst aus dem Blatt, dann zum vorigen Bereich", async () => {
    const u = userEvent.setup();
    zeichne();
    await u.click(nav().getByRole("button", { name: t("neu.bereich.budgets") }));
    await u.click(nav().getByRole("button", { name: t("neu.bereich.uebersicht") }));
    await u.click(screen.getByRole("button", { name: "Auf" }));
    await u.click(screen.getByRole("button", { name: t("neu.bearbeiten", { name: "Kesselmann" }) }));

    await zurueck();
    expect(screen.queryByRole("dialog", { name: "Innen" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Kesselmann" })).toBeInTheDocument();
    await zurueck();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(titel()).toBe(t("neu.bereich.uebersicht"));
    await zurueck();
    expect(titel()).toBe(t("neu.bereich.budgets"));
  });

  it("ein über den Knopf geschlossenes Blatt kostet danach keinen Druck auf „Zurück“", async () => {
    const u = userEvent.setup();
    zeichne();
    await u.click(nav().getByRole("button", { name: t("neu.bereich.budgets") }));
    await mehrOeffnen(u);
    await u.click(screen.getByRole("button", { name: t("neu.schliessen") }));
    await zurueck();
    expect(titel()).toBe(t("neu.bereich.uebersicht"));
  });

  it("aus „Mehr“ in einen Bereich: „Zurück“ überspringt das Blatt", async () => {
    const u = userEvent.setup();
    zeichne();
    await u.click(nav().getByRole("button", { name: t("neu.bereich.budgets") }));
    await mehrOeffnen(u);
    await u.click(within(screen.getByRole("dialog")).getByRole("button", { name: new RegExp(t("neu.bereich.konten")) }));
    await zurueck();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(titel()).toBe(t("neu.bereich.budgets"));
  });
});

/** Ein Gerät: die Abfragen aus `form.ts`, beantwortet nach Breite, Höhe und Bedienart. */
function geraet(breite: number, hoehe: number, finger = false) {
  const hoerer = new Set<() => void>();
  let mass = { breite, hoehe };
  vi.stubGlobal("matchMedia", (abfrage: string) => ({
    get matches() {
      const zahl = (was: string) => Number(new RegExp(`min-${was}: (\\d+)px`).exec(abfrage)?.[1] ?? 0);
      if (abfrage === ABFRAGEN.finger) return finger;
      return abfrage.includes("min-") && mass.breite >= zahl("width") && mass.hoehe >= zahl("height");
    },
    addEventListener: (_: string, h: () => void) => hoerer.add(h),
    removeEventListener: (_: string, h: () => void) => hoerer.delete(h),
  }));
  return {
    drehen: (b: number, h: number) =>
      act(() => {
        mass = { breite: b, hoehe: h };
        for (const x of [...hoerer]) x();
      }),
  };
}
const form = () => document.documentElement.dataset.neu;

describe("Formen", () => {
  it.each([
    ["Handy", 390, 844, true, "handy"],
    ["Handy quer", 844, 390, true, "handy"],
    ["Tablet hochkant", 820, 1180, true, "hoch"],
    ["Tablet quer", 1180, 820, true, "quer"],
    ["grosses Tablet quer", 1366, 1024, true, "quer"],
    ["schmales Fenster am Rechner", 1100, 800, false, "quer"],
    ["Rechner", 1440, 900, false, "breit"],
  ])("%s", (_, breite, hoehe, finger, erwartet) => {
    geraet(breite, hoehe, finger);
    zeichne();
    expect(form()).toBe(erwartet);
  });

  it("hochkant steht jeder Bereich in der Leiste, und die Seiten bleiben hinter der Seitenwahl", async () => {
    geraet(820, 1180, true);
    const u = userEvent.setup();
    zeichne();
    // Dazu der Weg in die alte Oberfläche.
    expect(nav().getAllByRole("button")).toHaveLength(BEREICHE.length + 1);
    expect(screen.queryByRole("button", { name: t("neu.mehr") })).toBeNull();
    expect(screen.getByRole("tab", { name: t("neu.seite.details") })).toBeInTheDocument();
    expect(await screen.findByText("Stand geladen")).toBeInTheDocument();
    expect(laden.details).not.toHaveBeenCalled();
    // Das Blatt sperrt hier, was darunter liegt, wie am Handy.
    await u.click(screen.getByRole("button", { name: "Auf" }));
    expect(document.querySelector(".n-blatt-grund")).not.toBeNull();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("in zwei Spalten sind beide Seiten da, ohne Seitenwahl, „Mehr“ und Pfeil", async () => {
    geraet(1440, 900);
    const u = userEvent.setup();
    zeichne();
    expect(await screen.findByText("Stand geladen")).toBeInTheDocument();
    expect(await screen.findByText("Details geladen")).toBeInTheDocument();
    for (const s of ["stand", "details"]) expect(screen.getByRole("region", { name: t(`neu.seite.${s}`) })).not.toHaveAttribute("inert");
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByRole("button", { name: t("neu.mehr") })).toBeNull();

    await u.click(nav().getByRole("button", { name: new RegExp(t("neu.bereich.konten")) }));
    expect(titel()).toBe(t("neu.bereich.konten"));
    expect(screen.queryByRole("button", { name: t("neu.zurUebersicht") })).toBeNull();
    expect(nav().getByRole("button", { name: t("neu.bereich.uebersicht") })).not.toHaveAttribute("aria-current");
  });
});

describe("Drei Seiten", () => {
  const geholt = vi.fn();
  function Notiz({ name }: { name: string }) {
    const [text, setText] = useState("");
    const [offen, setOffen] = useState(false);
    useState(() => geholt(name));
    return (
      <>
        <input aria-label={`Notiz ${name}`} value={text} onChange={(e) => setText(e.target.value)} />
        <Liste>
          <Zeile name={`Sache ${name}`} onKlick={() => setOffen(true)} />
        </Liste>
        {offen && (
          <Blatt titel={`Blatt ${name}`} onSchliessen={() => setOffen(false)}>
            <p>Inhalt</p>
          </Blatt>
        )}
      </>
    );
  }
  const SEITEN = ["ausgaben", "verlauf", "ausblick"] as const;
  const DREI = LEER.map((b) => (b.id === "analyse" ? { ...b, seiten: b.seiten.map((s) => ({ ...s, Seite: () => <Notiz name={s.id} /> })) } : b));
  const auf = () => {
    geholt.mockClear();
    act(() => gehe({ bereich: "analyse" }));
    render(<NeueOberflaeche sperren={() => {}} onAlterScreen={alterScreen} bereiche={DREI} />);
    return userEvent.setup();
  };
  const reiter = () => screen.queryAllByRole("tab").map((x) => x.textContent);
  const namen = (ids: readonly string[]) => ids.map((s) => t(`neu.seite.${s}`));
  const gewaehlt = () => screen.getByRole("tab", { selected: true }).textContent;
  const waehle = (u: ReturnType<typeof userEvent.setup>, s: string) => u.click(screen.getByRole("tab", { name: t(`neu.seite.${s}`) }));
  const notiz = (s: string) => screen.getByLabelText(`Notiz ${s}`);

  it("in einer Spalte sind es drei Reiter", async () => {
    geraet(820, 1180, true);
    const u = auf();
    expect(reiter()).toEqual(namen(SEITEN));
    expect(geholt.mock.calls.flat()).toEqual(["ausgaben"]);
    await waehle(u, "ausblick");
    expect(gewaehlt()).toBe(t("neu.seite.ausblick"));
    expect(geholt.mock.calls.flat()).toEqual(["ausgaben", "ausblick"]);
  });

  it.each([
    [1180, 820, true],
    [1440, 900, false],
  ])("bei %s × %s steht die erste links, die übrigen teilen sich die rechte Spalte", async (breite, hoehe, finger) => {
    geraet(breite, hoehe, finger);
    const u = auf();
    expect(reiter()).toEqual(namen(["verlauf", "ausblick"]));
    expect(gewaehlt()).toBe(t("neu.seite.verlauf"));
    expect(screen.getByRole("region", { name: t("neu.seite.ausgaben") })).not.toHaveAttribute("inert");
    expect(screen.getByRole("tabpanel", { name: t("neu.seite.verlauf") })).toContainElement(notiz("verlauf"));
    // Was noch niemand gewählt hat, holt auch hier nichts.
    expect(geholt.mock.calls.flat()).toEqual(["ausgaben", "verlauf"]);

    await u.type(notiz("verlauf"), "steht noch");
    await waehle(u, "ausblick");
    expect(gewaehlt()).toBe(t("neu.seite.ausblick"));
    expect(notiz("verlauf").closest(".n-seite")).toHaveAttribute("inert");
    expect(notiz("ausblick").closest(".n-seite")).not.toHaveAttribute("inert");
    expect(notiz("ausgaben").closest(".n-seite")).not.toHaveAttribute("inert");
    await waehle(u, "verlauf");
    expect(notiz("verlauf")).toHaveValue("steht noch");
    expect(geholt).toHaveBeenCalledTimes(3);
  });

  it("ein Blatt ersetzt die rechte Spalte samt der Seitenwahl", async () => {
    geraet(1440, 900);
    const u = auf();
    const wahl = screen.getByRole("tablist");
    await u.click(screen.getByRole("button", { name: "Sache ausgaben" }));
    expect(screen.getByRole("dialog", { name: "Blatt ausgaben" })).toBeInTheDocument();
    expect(wahl).toHaveAttribute("inert");
    expect(notiz("verlauf").closest(".n-seite")).toHaveAttribute("inert");
    expect(notiz("ausgaben").closest(".n-seite")).not.toHaveAttribute("inert");
    await u.click(screen.getByRole("button", { name: t("neu.schliessen") }));
    expect(wahl).not.toHaveAttribute("inert");
    expect(gewaehlt()).toBe(t("neu.seite.verlauf"));
  });

  it("wer dreht, behält Seite und Eingaben, auch in einem Blatt aus der rechten Spalte", async () => {
    const { drehen } = geraet(820, 1180, true);
    const u = auf();
    drehen(1180, 820);
    drehen(820, 1180);
    expect(gewaehlt()).toBe(t("neu.seite.ausgaben"));

    drehen(1180, 820);
    await waehle(u, "ausblick");
    await u.type(notiz("ausblick"), "neu");
    await u.click(screen.getByRole("button", { name: "Sache ausblick" }));
    drehen(820, 1180);
    expect(screen.getByRole("dialog", { name: "Blatt ausblick" })).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: t("neu.schliessen") }));
    expect(reiter()).toEqual(namen(SEITEN));
    expect(gewaehlt()).toBe(t("neu.seite.ausblick"));
    expect(notiz("ausblick")).toHaveValue("neu");
  });

  it("öffnet auf einer bestimmten Seite; die erste steht links ohnehin", async () => {
    geraet(1440, 900);
    const Weg = () => {
      const { oeffnen } = useRahmen();
      return <>{SEITEN.map((s) => <Knopf key={s} onKlick={() => oeffnen("analyse", { seite: s })}>{`Zu ${s}`}</Knopf>)}</>;
    };
    const u = userEvent.setup();
    render(<NeueOberflaeche sperren={() => {}} onAlterScreen={alterScreen} bereiche={DREI.map((b) => (b.id === "uebersicht" ? { ...b, seiten: [{ ...b.seiten[0], Seite: Weg }] } : b))} />);
    await u.click(screen.getByRole("button", { name: "Zu ausblick" }));
    expect(gewaehlt()).toBe(t("neu.seite.ausblick"));
    await zurueck();
    await u.click(screen.getByRole("button", { name: "Zu ausgaben" }));
    expect(gewaehlt()).toBe(t("neu.seite.verlauf"));
    expect(notiz("ausgaben").closest(".n-seite")).not.toHaveAttribute("inert");
  });
});

describe("Das Blatt neben der Liste", () => {
  function Aendern({ onSchliessen }: { onSchliessen: () => void }) {
    const [wert, setWert] = useState("");
    return (
      <Blatt titel="Ändern" onSchliessen={onSchliessen}>
        <Formular onSpeichern={() => undefined}>
          <Textfeld name="Notiz" wert={wert} onAendern={setWert} />
        </Formular>
      </Blatt>
    );
  }
  function Sache({ name, onSchliessen }: { name: string; onSchliessen: () => void }) {
    const [aendern, setAendern] = useState(false);
    return (
      <Blatt titel={name} stelle={name} onSchliessen={onSchliessen} onBearbeiten={() => setAendern(true)}>
        {aendern && <Aendern onSchliessen={() => setAendern(false)} />}
      </Blatt>
    );
  }
  function Sachen({ namen }: { namen: readonly string[] }) {
    const [offen, setOffen] = useState<string | null>(null);
    const [gezaehlt, setGezaehlt] = useState(0);
    return (
      <>
        <Liste>
          {namen.map((n) => (
            <Zeile key={n} name={n} onKlick={() => setOffen(n)} />
          ))}
          <Zeile name="Dessloch" aktionen={<Knopf onKlick={() => setOffen("Dessloch")}>Ansehen</Knopf>} />
        </Liste>
        <Knopf amOrt onKlick={() => setGezaehlt(gezaehlt + 1)}>
          Abhaken {gezaehlt}
        </Knopf>
        {offen && <Sache name={offen} onSchliessen={() => setOffen(null)} />}
      </>
    );
  }
  const Links = () => <Sachen namen={["Vibora", "Ohlert"]} />;
  const Rechts = () => <Sachen namen={["Kolbeck"]} />;
  const LISTEN = PROBE.map((b) => (b.id === "uebersicht" ? { ...b, seiten: [{ ...b.seiten[0], Seite: Links }, { ...b.seiten[1], Seite: Rechts }] } : b));
  const auf = () => {
    render(
      <StrictMode>
        <NeueOberflaeche sperren={() => {}} onAlterScreen={alterScreen} bereiche={LISTEN} />
      </StrictMode>,
    );
    return userEvent.setup();
  };
  const zeile = (name: string) => screen.getByRole("button", { name });
  const details = () => screen.getByLabelText(t("neu.seite.details"));
  const offene = () => screen.queryAllByRole("dialog").map((d) => within(d).getAllByRole("heading")[0].textContent);
  const stift = (name: string) => screen.getByRole("button", { name: t("neu.bearbeiten", { name }) });
  const frage = () => screen.queryByRole("dialog", { name: t("neu.verwerfen.titel") });
  let drehen: ReturnType<typeof geraet>["drehen"];
  beforeEach(() => {
    drehen = geraet(1440, 900).drehen;
  });

  it("ersetzt die Details, sperrt links nichts und zeigt, welche Zeile offen ist", async () => {
    const u = auf();
    await u.click(zeile("Vibora"));
    expect(offene()).toEqual(["Vibora"]);
    expect(document.querySelector(".n-blatt-grund")).toBeNull();
    expect(details()).toHaveAttribute("inert");
    expect(screen.getByRole("navigation")).toBeInTheDocument();
    expect(zeile("Vibora")).toHaveAttribute("aria-current", "true");
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Vibora" })).toHaveFocus());

    // Was links an Ort und Stelle etwas tut, lässt das Blatt stehen.
    await u.click(screen.getAllByRole("button", { name: "Abhaken 0" })[0]);
    expect(screen.getByRole("button", { name: "Abhaken 1" })).toBeInTheDocument();
    expect(offene()).toEqual(["Vibora"]);
  });

  it("ein Klick links wechselt es, samt allem, was daraus offen war", async () => {
    const u = auf();
    await u.click(zeile("Vibora"));
    await u.click(stift("Vibora"));
    expect(offene()).toEqual(["Vibora", "Ändern"]);
    await u.click(zeile("Ohlert"));
    expect(offene()).toEqual(["Ohlert"]);
    expect(zeile("Ohlert")).toHaveAttribute("aria-current", "true");
    expect(zeile("Vibora")).not.toHaveAttribute("aria-current");
    // Auch der Knopf in einer Zeile öffnet, und die Zeile ist es, die offen ist.
    await u.click(screen.getAllByRole("button", { name: "Ansehen" })[0]);
    expect(offene()).toEqual(["Dessloch"]);
    expect(document.querySelector("li[data-offen]")).toHaveTextContent("Dessloch");
    // Der Wechsel ist kein Schritt für „Zurück".
    await zurueck();
    expect(offene()).toEqual([]);
    expect(titel()).toBe(t("neu.bereich.uebersicht"));
  });

  it("Schliessen und Escape bringen die Details zurück, der Fokus geht an die Zeile", async () => {
    const u = auf();
    await u.click(zeile("Vibora"));
    await u.click(zeile("Ohlert"));
    await u.click(screen.getByRole("button", { name: t("neu.schliessen") }));
    expect(offene()).toEqual([]);
    expect(details()).not.toHaveAttribute("inert");
    await waitFor(() => expect(zeile("Ohlert")).toHaveFocus());
    expect(zeile("Ohlert")).not.toHaveAttribute("aria-current");

    // Aus den Details heraus: sie sind gesperrt, solange es offen ist, und danach wieder dran.
    await u.click(zeile("Kolbeck"));
    expect(details()).toHaveAttribute("inert");
    await u.keyboard("{Escape}");
    expect(offene()).toEqual([]);
    await waitFor(() => expect(zeile("Kolbeck")).toHaveFocus());
  });

  it("ein geändertes Formular fragt, bevor ein Klick links es wegwirft", async () => {
    const u = auf();
    await u.click(zeile("Vibora"));
    await u.click(stift("Vibora"));
    await u.type(screen.getByRole("textbox", { name: "Notiz" }), "neu");
    await u.click(zeile("Ohlert"));
    expect(frage()).toBeInTheDocument();
    // Escape bleibt beim Formular, mit dem, was darin steht.
    await u.keyboard("{Escape}");
    expect(offene()).toEqual(["Vibora", "Ändern"]);
    expect(screen.getByRole("textbox", { name: "Notiz" })).toHaveValue("neu");
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Notiz" })).toHaveFocus());

    // Auch die Navigation fragt.
    await u.click(nav().getByRole("button", { name: t("neu.bereich.budgets") }));
    expect(frage()).toBeInTheDocument();
    expect(titel()).toBe(t("neu.bereich.uebersicht"));
    // Wer stattdessen links etwas anderes antippt, bekommt danach das.
    await u.click(zeile("Ohlert"));
    await u.click(screen.getByRole("button", { name: t("neu.verwerfen.knopf") }));
    await waitFor(() => expect(offene()).toEqual(["Ohlert"]));
    expect(titel()).toBe(t("neu.bereich.uebersicht"));
  });

  it("nach dem Speichern fragt es nicht mehr", async () => {
    const u = auf();
    await u.click(zeile("Vibora"));
    await u.click(stift("Vibora"));
    await u.type(screen.getByRole("textbox", { name: "Notiz" }), "neu");
    await u.click(screen.getByRole("button", { name: t("neu.speichern") }));
    await u.click(zeile("Ohlert"));
    expect(offene()).toEqual(["Ohlert"]);
  });

  it("auch ein Blatt aus den Details übersteht das Drehen", async () => {
    const u = auf();
    await u.click(zeile("Kolbeck"));
    drehen(820, 1180);
    expect(offene()).toEqual(["Kolbeck"]);
  });

  it("wer das Tablet dreht, behält seine Eingabe", async () => {
    const u = auf();
    await u.click(zeile("Vibora"));
    await u.click(stift("Vibora"));
    const feld = screen.getByRole("textbox", { name: "Notiz" });
    await u.type(feld, "neu");
    drehen(820, 1180);
    expect(form()).toBe("hoch");
    expect(document.querySelector(".n-blatt-grund")).not.toBeNull();
    expect(screen.getByRole("textbox", { name: "Notiz" })).toBe(feld);
    drehen(1180, 820);
    expect(screen.getByRole("textbox", { name: "Notiz" })).toBe(feld);
    expect(feld).toHaveValue("neu");
  });
});

describe("Registrierung", () => {
  it("nennt jeden Bereich und jede Seite mit einem Text, den es gibt", () => {
    for (const b of BEREICHE) {
      for (const k of [b.name, ...b.seiten.map((s) => s.name)]) expect(i18n.exists(k), k).toBe(true);
      expect(new Set(b.seiten.map((s) => s.id)).size).toBe(b.seiten.length);
    }
    expect(new Set(BEREICHE.map((b) => b.id)).size).toBe(BEREICHE.length);
  });
});
