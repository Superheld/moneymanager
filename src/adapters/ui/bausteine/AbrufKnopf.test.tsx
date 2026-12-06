/** @vitest-environment jsdom */
// Der Abrufen-Knopf: lokal ein Knopf, mit dem Server gesperrt und mit Satz — weder still lokal
// noch ein roher Fehler.

import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n/i18n";
import { betriebSetzen } from "../../dienstzugang";
import { AbrufKnopf } from "./AbrufKnopf";

afterEach(() => betriebSetzen({ art: "lokal" }));

describe("AbrufKnopf", () => {
  it("lokal ruft ein Klick den Abruf", async () => {
    const abruf = vi.fn();
    render(<AbrufKnopf onClick={abruf} />);
    await userEvent.setup().click(screen.getByRole("button", { name: i18n.t("konten.abrufen") }));
    expect(abruf).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(i18n.t("bankabruf.serverKommt"))).toBeNull();
  });

  it("mit dem Server ist er gesperrt und sagt, dass der Abruf dort noch kommt; ein Klick tut nichts", async () => {
    betriebSetzen({ art: "server", adresse: "https://pi.beispiel.ts.net", token: "T".repeat(43) });
    const abruf = vi.fn();
    render(<AbrufKnopf onClick={abruf} />);
    const knopf = screen.getByRole("button", { name: i18n.t("konten.abrufen") });
    expect(knopf).toHaveAttribute("data-disabled");
    await userEvent.setup().click(knopf);
    expect(abruf).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent(i18n.t("bankabruf.serverKommt"));
  });

  it("im Fenster (Browser, vom Server ausgeliefert) ebenso", () => {
    betriebSetzen({ art: "fenster", adresse: "https://pi.beispiel.ts.net" });
    render(<AbrufKnopf onClick={vi.fn()} />);
    expect(screen.getByRole("button", { name: i18n.t("konten.abrufen") })).toHaveAttribute("data-disabled");
    expect(screen.getByText(i18n.t("bankabruf.serverKommt"))).toBeInTheDocument();
  });
});
