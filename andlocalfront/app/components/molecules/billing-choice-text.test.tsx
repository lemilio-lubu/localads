import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import BillingChoiceText from "./billing-choice-text";

const duarte = { name: "Inversiones Duarte", ruc: "1791122334001", email: "contabilidad@duarte.ec", own: false, isDefault: true };

describe("BillingChoiceText", () => {
  it("muestra nombre, RUC y correo, con la marca de otros datos y la de siempre si se pide", () => {
    render(<BillingChoiceText choice={duarte} showDefault />);
    expect(screen.getByText("Inversiones Duarte")).toBeInTheDocument();
    expect(screen.getByText("RUC 1791122334001")).toBeInTheDocument();
    expect(screen.getByText("contabilidad@duarte.ec")).toBeInTheDocument();
    expect(screen.getByText("otros datos")).toBeInTheDocument();
    expect(screen.getByText("siempre")).toBeInTheDocument();
  });

  it("tus datos llevan su marca; sin RUC lo dice; en línea van RUC y correo juntos", () => {
    const { container } = render(<BillingChoiceText choice={{ ...duarte, own: true, ruc: null }} inline />);
    expect(screen.getByText("tus datos")).toBeInTheDocument();
    expect(screen.queryByText("siempre")).not.toBeInTheDocument();
    expect(container).toHaveTextContent("sin RUC registrado · contabilidad@duarte.ec");
  });

  it("puede ocultar la marca de otros datos", () => {
    render(<BillingChoiceText choice={duarte} showOther={false} />);
    expect(screen.queryByText("otros datos")).not.toBeInTheDocument();
  });
});
