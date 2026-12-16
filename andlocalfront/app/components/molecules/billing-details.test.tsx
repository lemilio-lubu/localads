import { render, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import BillingDetails from "./billing-details";

describe("BillingDetails", () => {
  it("lista cada dato con su nombre y dice cuándo falta", () => {
    const { container } = render(<BillingDetails id="detalle" rows={[{ label: "correo", value: "pagos@andes.ec" }, { label: "teléfono", value: null }]} />);
    const list = container.querySelector("dl")!;
    expect(list).toHaveAttribute("id", "detalle");
    expect(within(list).getByText("correo").nextSibling).toHaveTextContent("pagos@andes.ec");
    const empty = within(list).getByText("sin registrar");
    expect(empty).toHaveAttribute("data-empty", "true");
    expect(within(list).getByText("teléfono").nextSibling).toBe(empty);
  });

  it("un dato con varios valores va uno por línea", () => {
    const { container } = render(<BillingDetails id="d" rows={[{ label: "correo", value: ["Bogati Norte: norte@bogati.ec", "Bogati Sur: sur@bogati.ec"] }]} />);
    const lines = container.querySelectorAll("dd span");
    expect([...lines].map((line) => line.textContent)).toEqual(["Bogati Norte: norte@bogati.ec", "Bogati Sur: sur@bogati.ec"]);
    expect(container.querySelector("dd")).not.toHaveAttribute("data-empty");
  });
});
