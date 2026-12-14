import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import BillingChoiceOptions from "./billing-choice-options";

const options = [
  { id: "own", name: "Bogati S.A.", ruc: "1790011674001", email: "facturacion@bogati.ec", own: true, isDefault: true },
  { id: "p1", name: "Inversiones Duarte", ruc: "1791122334001", email: "contabilidad@duarte.ec", own: false, isDefault: false },
];

describe("BillingChoiceOptions", () => {
  it("es un grupo de radios: marca la elegida y avisa al elegir otra, también con el teclado", async () => {
    const onSelect = vi.fn();
    render(<BillingChoiceOptions name="billing" label="Datos de facturación" options={options} selected="own" onSelect={onSelect} />);
    expect(screen.getByRole("radiogroup", { name: "Datos de facturación" })).toBeInTheDocument();
    const [own, duarte] = screen.getAllByRole("radio");
    expect(own).toBeChecked();
    expect(duarte).not.toBeChecked();
    await userEvent.click(screen.getByText("Inversiones Duarte"));
    expect(onSelect).toHaveBeenCalledWith("p1");
    own!.focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(onSelect).toHaveBeenLastCalledWith("p1");
  });

  it("deshabilitado no deja elegir", () => {
    render(<BillingChoiceOptions name="billing" label="Datos" options={options} selected="own" onSelect={vi.fn()} disabled />);
    for (const radio of screen.getAllByRole("radio")) expect(radio).toBeDisabled();
  });
});
