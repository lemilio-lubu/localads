import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import BillingConfirmLine, { billingDeliveryNote } from "./billing-confirm-line";

const duarte = { name: "Inversiones Duarte", ruc: "1791122334001", email: "contabilidad@duarte.ec", own: false };

describe("BillingConfirmLine", () => {
  it("repite a quién se factura y, a crédito con otros datos, a nombre de quién queda", () => {
    const { container } = render(<BillingConfirmLine billedTo={duarte} credit />);
    expect(container).toHaveTextContent("Factura a Inversiones DuarteRUC 1791122334001A crédito, a su nombre. El pago es tuyo.");
  });

  it("con tus datos, o en prepago, no añade el aviso de crédito; sin RUC no lo inventa", () => {
    const { rerender } = render(<BillingConfirmLine billedTo={{ ...duarte, own: true }} credit />);
    expect(screen.queryByText(/A crédito/)).not.toBeInTheDocument();
    rerender(<BillingConfirmLine billedTo={{ ...duarte, ruc: null }} credit={false} />);
    expect(screen.queryByText(/RUC/)).not.toBeInTheDocument();
    expect(screen.queryByText(/A crédito/)).not.toBeInTheDocument();
  });

  it("la nota final dice a qué correo llega la factura", () => {
    const { container } = render(<p>{billingDeliveryNote(duarte)}</p>);
    expect(container).toHaveTextContent("La factura a nombre de Inversiones Duarte llegará a contabilidad@duarte.ec en máximo 3 horas. También la encuentras en tus transacciones.");
  });
});
