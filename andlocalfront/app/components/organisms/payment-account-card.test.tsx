import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import PaymentAccountCard from "./payment-account-card";

/* Los datos que el cliente teclea en su banco, cada uno copiable. Si el
   portapapeles se niega, se dice y el valor queda seleccionado a mano. */
const account = { bankName: "Produbanco", accountType: "Corriente", accountNumber: "02005405407", holderName: "AND Local Ads S.A.", holderTaxId: "1790000000001", email: "pagos@and.ec", phone: "0999999999", updatedAt: "2026-11-20T15:00:00.000Z" };
const plain = (text: string | null | undefined) => text?.replace(/\s/g, " ");

function setup(props: Partial<Parameters<typeof PaymentAccountCard>[0]> = {}) {
  const user = userEvent.setup();
  const write = vi.spyOn(navigator.clipboard, "writeText");
  const view = render(<PaymentAccountCard account={account} {...props} />);
  return { ...view, user, write };
}

afterEach(() => vi.useRealTimers());

describe("PaymentAccountCard: a dónde transferir", () => {
  it("sin monto, el título es el banco y el tipo de cuenta", () => {
    setup();
    expect(screen.getByRole("region", { name: "Datos para tu transferencia" })).toBeInTheDocument();
    expect(screen.getByText("transfiere a")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Produbanco" })).toBeInTheDocument();
    expect(screen.getByText("Corriente")).toBeInTheDocument();
  });

  it("con monto, el título es lo que se transfiere y debajo a qué cuenta", () => {
    setup({ amount: 1001.13 });
    expect(plain(screen.getByRole("heading").textContent)).toBe("US$ 1.001,13");
    expect(screen.getByText("a Produbanco · Corriente")).toBeInTheDocument();
  });

  it("cada dato principal se copia con su botón y se anuncia", async () => {
    const { user, write } = setup();
    expect(screen.getByText("02005405407")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copiar número de cuenta" }));
    expect(write).toHaveBeenCalledWith("02005405407");
    expect(screen.getByRole("button", { name: "Copiar número de cuenta" })).toHaveTextContent("copiado");
    expect(screen.getByRole("status")).toHaveTextContent("Copiado");
    await user.click(screen.getByRole("button", { name: "Copiar titular" }));
    expect(write).toHaveBeenLastCalledWith("AND Local Ads S.A.");
    await user.click(screen.getByRole("button", { name: "Copiar RUC o identificación" }));
    expect(write).toHaveBeenLastCalledWith("1790000000001");
  });

  it("si el portapapeles se niega, lo dice y deja el valor seleccionado", async () => {
    const { user, write } = setup();
    write.mockRejectedValueOnce(new Error("denegado"));
    const select = vi.spyOn(window.getSelection()!, "selectAllChildren");
    await user.click(screen.getByRole("button", { name: "Copiar titular" }));
    expect(screen.getByRole("button", { name: "Copiar titular" })).toHaveTextContent("cópialo a mano");
    expect(select).toHaveBeenCalledWith(screen.getByText("AND Local Ads S.A."));
    expect(screen.getByRole("status")).toHaveTextContent("No se pudo copiar; cópialo a mano");
  });

  it("la referencia aparece con su botón; detallada explica que es siempre la misma", async () => {
    const { user, write } = setup({ reference: "AND-1A2B3C4D", detailed: true });
    expect(screen.getByText("AND-1A2B3C4D")).toBeInTheDocument();
    expect(screen.getByText("escríbela en el concepto")).toBeInTheDocument();
    expect(screen.getByText("Es siempre la misma: guárdala en tu banco una vez y así reconocemos tu pago.")).toBeInTheDocument();
    expect(screen.getByText("Actualizada el 20/11/2026")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copiar referencia" }));
    expect(write).toHaveBeenCalledWith("AND-1A2B3C4D");
  });

  it("sin referencia (equipo) no hay fila de referencia ni nota", () => {
    setup({ detailed: true });
    expect(screen.queryByText("referencia")).not.toBeInTheDocument();
    expect(screen.queryByText(/Es siempre la misma/)).not.toBeInTheDocument();
  });

  it("detallada sin fecha de actualización no la inventa", () => {
    setup({ account: { ...account, updatedAt: undefined }, detailed: true });
    expect(screen.queryByText(/Actualizada el/)).not.toBeInTheDocument();
  });

  it("correo y celular van en un desplegable aparte, solo los que hay", async () => {
    const { user, write } = setup();
    expect(screen.getByText("si tu banco pide correo o celular")).toBeInTheDocument();
    await user.click(screen.getByText("si tu banco pide correo o celular"));
    await user.click(screen.getByRole("button", { name: "Copiar correo" }));
    expect(write).toHaveBeenCalledWith("pagos@and.ec");
    await user.click(screen.getByRole("button", { name: "Copiar celular" }));
    expect(write).toHaveBeenLastCalledWith("0999999999");
  });

  it("sin correo ni celular no hay desplegable", () => {
    setup({ account: { ...account, email: null, phone: null } });
    expect(screen.queryByText("si tu banco pide correo o celular")).not.toBeInTheDocument();
  });

  it("solo con celular, el desplegable trae solo el celular", () => {
    setup({ account: { ...account, email: null } });
    expect(screen.queryByRole("button", { name: "Copiar correo" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copiar celular" })).toBeInTheDocument();
  });

  it("«copiar todo» copia el bloque armado y dice si salió", async () => {
    const { user, write } = setup({ copyAllText: "Produbanco\nTitular: AND" });
    await user.click(screen.getByRole("button", { name: "copiar todo" }));
    expect(write).toHaveBeenCalledWith("Produbanco\nTitular: AND");
    expect(screen.getByRole("button", { name: "copiado" })).toBeInTheDocument();
  });

  it("«copiar todo» que falla lo dice en el propio botón", async () => {
    const { user, write } = setup({ copyAllText: "Produbanco" });
    write.mockRejectedValueOnce(new Error("denegado"));
    await user.click(screen.getByRole("button", { name: "copiar todo" }));
    expect(screen.getByRole("button", { name: "no se pudo copiar" })).toBeInTheDocument();
  });

  it("en modo solo lectura no hay ningún botón de copiar", () => {
    setup({ quiet: true, copyAllText: "todo", reference: "AND-1" });
    const card = screen.getByRole("region", { name: "Datos para tu transferencia" });
    expect(card).toHaveClass("quiet");
    expect(within(card).queryAllByRole("button")).toHaveLength(0);
  });

  it("compacta apila etiqueta y valor; la nota va al pie", () => {
    setup({ compact: true, note: <span>Transfiere el monto exacto.</span> });
    expect(screen.getByRole("region", { name: "Datos para tu transferencia" })).toHaveClass("compact");
    expect(screen.getByText("Transfiere el monto exacto.")).toBeInTheDocument();
  });

  it("el aviso de copiado se borra a los 2,4 segundos", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } });
    render(<PaymentAccountCard account={account} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Copiar titular" })); });
    expect(screen.getByRole("status")).toHaveTextContent("Copiado");
    act(() => { vi.advanceTimersByTime(2399); });
    expect(screen.getByRole("status")).toHaveTextContent("Copiado");
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.getByRole("status")).toHaveTextContent("");
    expect(screen.getByRole("button", { name: "Copiar titular" })).not.toHaveTextContent("copiado");
  });
});
