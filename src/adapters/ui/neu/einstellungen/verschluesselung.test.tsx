/** @vitest-environment jsdom */
// Passphrase ändern, Code ansehen, neuer Schlüssel: dieselben Prüfungen wie in der alten Karte
// (`ui/zugang/VerschluesselungCard.test.tsx`), dazu, dass mit dem Blatt auch das Geheimnis geht.
// Passphrasen und Codes sind erfunden, Rust ist gefälscht.

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rust = vi.hoisted(() => ({ wechseln: vi.fn(), code: vi.fn(), schluessel: vi.fn() }));
vi.mock("../../../dienstzugang", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  zugangPassphraseWechseln: rust.wechseln,
  zugangCodeZeigen: rust.code,
  zugangSchluesselWechseln: rust.schluessel,
}));

import i18n from "../../../../i18n/i18n";
import { Verschluesselung } from "./Verschluesselung";

const z = (k: string, w: Record<string, unknown> = {}) => String(i18n.t(`neu.einstellungen.zugang.${k}`, w));
const ALT = "die alte lange Passphrase";
const NEU = "die neue lange Passphrase";
const CODE = "ABCD-EFGH-IJKL";
const NEUER = "NEUE-RCOD-EHIE";
const schliessen = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  rust.wechseln.mockResolvedValue({ art: "fertig" });
  rust.code.mockResolvedValue(CODE);
  rust.schluessel.mockResolvedValue({ wiederherstellungscode: NEUER, sicherungenUmgestellt: 3, sicherungenUebrig: 0 });
});

async function oeffnen(was: "aendern" | "code" | "schluessel") {
  const u = userEvent.setup();
  render(<Verschluesselung onSchliessen={schliessen} />);
  await u.click(screen.getByRole("button", { name: new RegExp(`^${z(was)}`) }));
  return { u, b: within(await screen.findByRole("dialog", { name: z(was) })) };
}
const zu = String(i18n.t("neu.schliessen"));

describe("Passphrase ändern", () => {
  async function ausfuellen(wiederholung: string) {
    const { u, b } = await oeffnen("aendern");
    for (const [feld, text] of [["alte", ALT], ["neue", NEU], ["nochEinmal", wiederholung]] as const) {
      const f = b.getByLabelText(z(feld));
      expect(f).toHaveAttribute("type", "password");
      expect(f).toHaveAttribute("autocomplete", "off");
      await u.type(f, text);
    }
    await u.click(b.getByRole("button", { name: z("aendern") }));
    return b;
  }

  it("ändert sie und räumt die Felder", async () => {
    const b = await ausfuellen(NEU);
    expect(await b.findByText(z("geaendert"))).toBeInTheDocument();
    expect(rust.wechseln).toHaveBeenCalledExactlyOnceWith(ALT, NEU);
    expect(document.querySelector('input[type="password"]')).toBeNull();
  });

  it("ruft gar nicht erst auf, wenn die Wiederholung abweicht", async () => {
    const b = await ausfuellen(`${NEU}x`);
    expect(await b.findByRole("alert")).toHaveTextContent(z("ungleich"));
    expect(rust.wechseln).not.toHaveBeenCalled();
  });

  it.each([
    ["alteFalsch", { art: "alteFalsch" }, z("alteFalsch")],
    ["zuKurz", { art: "abgelehnt", befund: { taugt: false, grund: "zuKurz" } }, null],
  ])("sagt, warum es nicht geht: %s", async (_name, antwort, satz) => {
    rust.wechseln.mockResolvedValue(antwort);
    const klage = await (await ausfuellen(NEU)).findByRole("alert");
    if (satz) expect(klage).toHaveTextContent(satz);
    else expect(klage).toHaveTextContent(/\d/);
  });

  it("zeigt bei einer Störung nie den Text von Rust", async () => {
    rust.wechseln.mockRejectedValue(`Huelle nicht schreibbar: ${NEU}`);
    const klage = await (await ausfuellen(NEU)).findByRole("alert");
    expect(klage).toHaveTextContent(z("fehler"));
    expect(document.body.textContent).not.toContain(NEU);
  });
});

describe("Wiederherstellungscode", () => {
  it("steht erst nach der Passphrase da und geht mit dem Blatt", async () => {
    const { u, b } = await oeffnen("code");
    expect(rust.code).not.toHaveBeenCalled();
    await u.type(b.getByLabelText(z("feld")), ALT);
    await u.click(b.getByRole("button", { name: z("codeKnopf") }));
    expect(await b.findByText(CODE)).toBeInTheDocument();
    await u.click(b.getByRole("button", { name: zu }));
    await waitFor(() => expect(screen.queryByText(CODE)).toBeNull());
    // Wieder geöffnet, fragt es wieder.
    await u.click(screen.getByRole("button", { name: new RegExp(`^${z("code")}`) }));
    expect(await screen.findByLabelText(z("feld"))).toHaveValue("");
    expect(screen.queryByText(CODE)).toBeNull();
  });

  it("eine falsche Passphrase zeigt keinen", async () => {
    rust.code.mockResolvedValue(null);
    const { u, b } = await oeffnen("code");
    await u.type(b.getByLabelText(z("feld")), "falsch geraten");
    await u.click(b.getByRole("button", { name: z("codeKnopf") }));
    expect(await b.findByRole("alert")).toHaveTextContent(z("falsch"));
    expect(document.querySelector(".n-code")).toBeNull();
  });
});

describe("Neuer Schlüssel", () => {
  async function erzeugen(passphrase = ALT) {
    const { u, b } = await oeffnen("schluessel");
    await u.type(b.getByLabelText(z("feld")), passphrase);
    await u.click(b.getByRole("button", { name: z("schluessel") }));
    return { u, b };
  }

  it("zeigt den neuen Code und nennt die umgestellten Sicherungen", async () => {
    const { b } = await erzeugen();
    expect(await b.findByText(NEUER)).toBeInTheDocument();
    expect(rust.schluessel).toHaveBeenCalledExactlyOnceWith(ALT);
    expect(b.getByText(z("umgestellt", { count: 3 }))).toBeInTheDocument();
    expect(b.queryByText(z("uebrig", { count: 0 }))).toBeNull();
  });

  it("sagt es, wenn Sicherungen am alten Code hängen bleiben", async () => {
    rust.schluessel.mockResolvedValue({ wiederherstellungscode: NEUER, sicherungenUmgestellt: 0, sicherungenUebrig: 2 });
    expect(await (await erzeugen()).b.findByText(z("uebrig", { count: 2 }))).toBeInTheDocument();
  });

  it("meldet eine falsche Passphrase und einen Fehlschlag, ohne einen Code zu zeigen", async () => {
    rust.schluessel.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("kein Platz"));
    const { u, b } = await erzeugen("falsch geraten");
    expect(await b.findByRole("alert")).toHaveTextContent(z("falsch"));
    await u.click(b.getByRole("button", { name: z("schluessel") }));
    await waitFor(() => expect(b.getByRole("alert")).toHaveTextContent(z("fehler")));
    expect(document.querySelector(".n-code")).toBeNull();
  });

  it("bleibt offen, solange es läuft: sonst ginge der neue Code verloren", async () => {
    let fertig: (w: unknown) => void = () => {};
    rust.schluessel.mockReturnValue(new Promise((r) => (fertig = r)));
    const { u, b } = await erzeugen();
    expect(await b.findByText(z("schluesselLaeuft"))).toBeInTheDocument();
    await u.keyboard("{Escape}");
    await u.click(b.getByRole("button", { name: zu }));
    expect(schliessen).not.toHaveBeenCalled();
    fertig({ wiederherstellungscode: NEUER, sicherungenUmgestellt: 0, sicherungenUebrig: 0 });
    expect(await b.findByText(NEUER)).toBeInTheDocument();
    await u.click(b.getByRole("button", { name: zu }));
    await waitFor(() => expect(screen.queryByText(NEUER)).toBeNull());
  });
});
