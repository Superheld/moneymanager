/** @vitest-environment jsdom */
// Der Abrufen-Knopf: in jedem Betrieb ein Knopf. Seit 3c läuft der Abruf im Server-Betrieb als
// Auftrag auf dem Server; es gibt weder eine gesperrte Form noch einen Hinweis „kommt noch“.

import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n/i18n";
import { betriebSetzen } from "../../dienstzugang";
import { AbrufKnopf } from "./AbrufKnopf";

afterEach(() => betriebSetzen({ art: "lokal" }));

describe("AbrufKnopf", () => {
  it("ein Klick ruft den Abruf", async () => {
    const abruf = vi.fn();
    render(<AbrufKnopf onClick={abruf} />);
    await userEvent.setup().click(screen.getByRole("button", { name: i18n.t("konten.abrufen") }));
    expect(abruf).toHaveBeenCalledTimes(1);
  });

  it("mit dem Server ebenso: nicht gesperrt, ohne Hinweis", async () => {
    betriebSetzen({ art: "server", adresse: "https://pi.beispiel.ts.net", token: "T".repeat(43) });
    const abruf = vi.fn();
    render(<AbrufKnopf onClick={abruf} />);
    const knopf = screen.getByRole("button", { name: i18n.t("konten.abrufen") });
    expect(knopf).not.toHaveAttribute("data-disabled");
    await userEvent.setup().click(knopf);
    expect(abruf).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("im Fenster (Browser, vom Server ausgeliefert) ebenso", () => {
    betriebSetzen({ art: "fenster", adresse: "https://pi.beispiel.ts.net" });
    render(<AbrufKnopf onClick={vi.fn()} />);
    expect(screen.getByRole("button", { name: i18n.t("konten.abrufen") })).not.toHaveAttribute("data-disabled");
  });
});
