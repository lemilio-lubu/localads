import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import RechargeConfirmModal from "./recharge-confirm-modal";

const lines = [{ platform: "META" as const, amount: 300 }];
const duarte = { name: "Inversiones Duarte", ruc: "1791122334001", email: "contabilidad@duarte.ec", own: false };

describe("RechargeConfirmModal: a quién se factura", () => {
  it("antes de deslizar repite a quién se factura y, a crédito con otros datos, a nombre de quién queda", () => {
    render(<RechargeConfirmModal step="confirm" lines={lines} prepaid={false} billedTo={duarte} error="" onConfirm={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog")).toHaveTextContent("Factura a Inversiones DuarteRUC 1791122334001A crédito, a su nombre. El pago es tuyo.");
  });

  it("al recibirla dice a qué correo llega la factura", () => {
    render(<RechargeConfirmModal step="done" lines={lines} prepaid billedTo={duarte} error="" onConfirm={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog")).toHaveTextContent("La factura a nombre de Inversiones Duarte llegará a contabilidad@duarte.ec en máximo 3 horas.");
  });

  it("sin datos de facturación conocidos conserva el aviso de siempre", () => {
    render(<RechargeConfirmModal step="done" lines={lines} prepaid error="" onConfirm={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog")).toHaveTextContent("Tu factura te llegará de manera automática al correo");
    expect(screen.queryByText(/Factura a/)).not.toBeInTheDocument();
  });
});
