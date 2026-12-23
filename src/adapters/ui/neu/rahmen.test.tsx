/** @vitest-environment jsdom */
// Der Rahmen der neuen Oberfläche: Navigation, Zurück, Laden beim Besuch, das Blatt mit der
// Tastatur und die breite Form. Mit eigener Registrierung, damit die Tests nicht an Bereichen
// hängen, die erst noch gebaut werden.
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
import { BREIT_ABFRAGE } from "./bausteine/form";
import { Knopf } from "./bausteine/Knopf";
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

describe("Breit", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", (abfrage: string) => ({ matches: abfrage === BREIT_ABFRAGE, addEventListener: () => {}, removeEventListener: () => {} }));
  });

  it("zeigt alle Seiten nebeneinander mit Namen, ohne Seitenwahl, „Mehr“ und Pfeil", async () => {
    const u = userEvent.setup();
    zeichne();
    expect(document.documentElement.dataset.neu).toBe("breit");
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

describe("Registrierung", () => {
  it("nennt jeden Bereich und jede Seite mit einem Text, den es gibt", () => {
    for (const b of BEREICHE) {
      for (const k of [b.name, ...b.seiten.map((s) => s.name)]) expect(i18n.exists(k), k).toBe(true);
      expect(new Set(b.seiten.map((s) => s.id)).size).toBe(b.seiten.length);
    }
    expect(new Set(BEREICHE.map((b) => b.id)).size).toBe(BEREICHE.length);
  });
});
