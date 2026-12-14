import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import BillingRecipientSummary from "./billing-recipient-summary";

const own = { name: "Bogati S.A.", ruc: "1790011674001", email: "facturacion@bogati.ec", own: true };

describe("BillingRecipientSummary", () => {
  it("dice a quién se factura y «cambiar» abre el selector, también con el teclado", async () => {
    const onChange = vi.fn();
    const { container } = render(<BillingRecipientSummary choice={own} onChange={onChange} />);
    expect(screen.getByText("Factura a")).toBeInTheDocument();
    expect(container).toHaveTextContent("Bogati S.A.tus datosRUC 1790011674001 · facturacion@bogati.ec");
    const change = screen.getByRole("button", { name: "cambiar a quién se factura" });
    expect(change).toHaveAttribute("aria-haspopup", "dialog");
    change.focus();
    await userEvent.keyboard("{Enter}");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("mientras se envía la recarga no se puede cambiar", () => {
    render(<BillingRecipientSummary choice={{ ...own, own: false }} onChange={vi.fn()} disabled />);
    expect(screen.getByText("otros datos")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "cambiar a quién se factura" })).toBeDisabled();
  });
});
