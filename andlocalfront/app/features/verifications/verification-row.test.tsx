import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { pendingVerification, verificationPayment } from "../../../test/fixtures-verificaciones";
import VerificationRow from "./verification-row";

/* Una transferencia en la lista de verificaciones: solo pinta y avisa. */
const plain = (text: string | null | undefined) => text?.replace(/\s/g, " ");

describe("VerificationRow: una transferencia por verificar", () => {
  it("dice fecha, cliente, código, banco, importes y estado", () => {
    render(<VerificationRow item={pendingVerification()} busy={false} onOpen={vi.fn()} />);
    const row = screen.getByRole("article");
    expect(row).toHaveTextContent("10/12/2026");
    expect(screen.getByText("Migo Norte")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /TX-1/ })).toBeInTheDocument();
    expect(screen.getByText("Produbanco")).toBeInTheDocument();
    expect(plain(screen.getByText(/^US\$/, { selector: ".expected" }).textContent)).toBe("US$ 59,51");
    expect(plain(screen.getByText(/^recarga/).textContent)).toBe("recarga US$ 50,00");
    expect(screen.getByText("En revisión")).toBeInTheDocument();
  });

  it("de una sola recarga no dice cuántas cubre; sin banco leído, «No identificado»", () => {
    render(<VerificationRow item={pendingVerification({ bank: null })} busy={false} onOpen={vi.fn()} />);
    expect(screen.queryByText(/recargas/)).not.toBeInTheDocument();
    expect(screen.getByText("No identificado")).toBeInTheDocument();
  });

  it("si paga varias recargas de varias sucursales, lo dice", () => {
    const payments = [verificationPayment(), verificationPayment({ paymentId: "p2", clientId: "sur", clientName: "Migo Sur" })];
    render(<VerificationRow item={pendingVerification({ payments })} busy={false} onOpen={vi.fn()} />);
    expect(screen.getByText("2 recargas de 2 sucursales")).toBeInTheDocument();
  });

  it("si ya la decidió alguien, dice quién", () => {
    render(<VerificationRow item={pendingVerification({ status: "APROBADA", decidedByName: "Ana" })} busy={false} onOpen={vi.fn()} />);
    expect(screen.getByText("Aprobada")).toBeInTheDocument();
    expect(screen.getByText("por Ana")).toBeInTheDocument();
  });

  it("«revisar» abre la revisión; ocupada, no se puede pulsar", async () => {
    const onOpen = vi.fn();
    const { rerender } = render(<VerificationRow item={pendingVerification()} busy={false} onOpen={onOpen} />);
    const review = screen.getByRole("button", { name: "revisar" });
    expect(review).toHaveAttribute("aria-haspopup", "dialog");
    await userEvent.click(review);
    expect(onOpen).toHaveBeenCalledOnce();
    rerender(<VerificationRow item={pendingVerification()} busy onOpen={onOpen} />);
    expect(screen.getByRole("button", { name: "revisar" })).toBeDisabled();
  });
});
