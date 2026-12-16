import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { billingBook } from "../../../test/fixtures-facturacion";
import { billingChoices } from "../../lib/billing-profiles-api";
import type { BillingChoiceState } from "../../lib/use-billing-choice";
import RechargeBillTo from "./recharge-bill-to";

vi.mock("../../lib/billing-profiles-api", async (original) => ({ ...(await original<typeof import("../../lib/billing-profiles-api")>()), addBillingProfile: vi.fn(), setDefaultBillingProfile: vi.fn() }));

const [own, duarte] = billingChoices(billingBook());

function state(overrides: Partial<BillingChoiceState> = {}): BillingChoiceState {
  return { book: billingBook(), choice: own!, loading: false, error: "", choose: vi.fn(), resetToDefault: vi.fn(), retry: vi.fn(), ...overrides };
}

const renderBillTo = (billing: BillingChoiceState, postpaid = true) => render(<RechargeBillTo clientId="c1" billing={billing} postpaid={postpaid} creditOwner="Bogati Norte" lead="Tus datos y los que guardes para facturar." />);

describe("RechargeBillTo: la línea «Factura a» de la recarga", () => {
  it("con tus datos no avisa nada; «cambiar» abre el selector y lo elegido vuelve a la recarga", async () => {
    const billing = state();
    renderBillTo(billing);
    expect(screen.getByText("Factura a")).toBeInTheDocument();
    expect(screen.queryByText(/La factura a crédito/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "cambiar a quién se factura" }));
    await userEvent.click(screen.getByRole("radio", { name: /Inversiones Duarte/ }));
    await userEvent.click(screen.getByRole("button", { name: "usar estos datos" }));
    expect(billing.choose).toHaveBeenCalledWith("p1", billingBook());
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("en pospago con otros datos avisa a nombre de quién queda la factura a crédito", () => {
    renderBillTo(state({ choice: duarte! }));
    expect(screen.getByText(/La factura a crédito quedará a nombre de/)).toHaveTextContent("La factura a crédito quedará a nombre de Inversiones Duarte. El pago lo sigues haciendo tú, dentro del crédito de Bogati Norte.");
  });

  it("no repite el punto si el nombre ya termina en uno", () => {
    render(<RechargeBillTo clientId="c1" billing={state({ choice: { ...duarte!, name: "Andes Trading S.A." } })} postpaid creditOwner="Bogati S.A." lead="" />);
    expect(screen.getByText(/La factura a crédito quedará a nombre de/)).toHaveTextContent("La factura a crédito quedará a nombre de Andes Trading S.A. El pago lo sigues haciendo tú, dentro del crédito de Bogati S.A.");
  });

  it("en prepago no hay aviso de crédito; sin sucursal de empresa dice «tu crédito»", () => {
    const { unmount } = renderBillTo(state({ choice: duarte! }), false);
    expect(screen.queryByText(/La factura a crédito/)).not.toBeInTheDocument();
    unmount();
    render(<RechargeBillTo clientId="c1" billing={state({ choice: duarte! })} postpaid creditOwner={null} lead="" />);
    expect(screen.getByText(/dentro de tu crédito\./)).toBeInTheDocument();
  });

  it("mientras carga lo dice, y si falla deja reintentar sin bloquear la recarga", async () => {
    const { rerender } = renderBillTo(state({ book: null, choice: null, loading: true }));
    expect(screen.getByRole("status")).toHaveTextContent("Cargando a quién se factura…");
    const failed = state({ book: null, choice: null, error: "sin conexión" });
    rerender(<RechargeBillTo clientId="c1" billing={failed} postpaid creditOwner={null} lead="" />);
    expect(screen.getByRole("alert")).toHaveTextContent("No pudimos cargar a quién se factura. Si recargas así, se usan los datos que tienes marcados para siempre.");
    await userEvent.click(screen.getByRole("button", { name: "reintentar" }));
    expect(failed.retry).toHaveBeenCalled();
  });
});
