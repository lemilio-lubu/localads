import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import BillingProfileForm from "./billing-profile-form";

function renderForm(props: Partial<Parameters<typeof BillingProfileForm>[0]> = {}) {
  const onSubmit = vi.fn();
  render(<BillingProfileForm submitLabel="guardar y usar" submitting={false} error="" onSubmit={onSubmit} {...props} />);
  return onSubmit;
}

describe("BillingProfileForm", () => {
  it("valida el RUC mientras se escribe, como en la ficha del admin", async () => {
    renderForm();
    const ruc = screen.getByLabelText("RUC");
    expect(screen.getByText("0/13 dígitos")).toBeInTheDocument();
    await userEvent.type(ruc, "179112233400");
    expect(screen.getByText("12/13 dígitos")).toBeInTheDocument();
    await userEvent.type(ruc, "1");
    expect(screen.getByText("sociedad · 13/13 dígitos")).toBeInTheDocument();
  });

  it("al enviar vacío marca cada campo obligatorio y no envía", async () => {
    const onSubmit = renderForm();
    await userEvent.click(screen.getByRole("button", { name: "guardar y usar" }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText("Escribe el RUC.")).toBeInTheDocument();
    expect(screen.getByText("Escribe el nombre o la razón social.")).toBeInTheDocument();
    expect(screen.getByText("Escribe el correo: ahí llega la factura.")).toBeInTheDocument();
    expect(screen.getByLabelText("RUC")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("RUC")).toHaveFocus();
  });

  it("un campo muestra su error al salir de él", async () => {
    renderForm();
    await userEvent.type(screen.getByLabelText("Correo"), "pagos@");
    await userEvent.tab();
    expect(screen.getByText("El correo no es válido.")).toBeInTheDocument();
    expect(screen.queryByText("Escribe el RUC.")).not.toBeInTheDocument();
  });

  it("envía los datos limpios, sin opcionales vacíos, y si se marcó usarlos siempre", async () => {
    const onSubmit = renderForm({ offerMakeDefault: true });
    await userEvent.type(screen.getByLabelText("RUC"), "1791-1223-34001");
    await userEvent.type(screen.getByLabelText("Nombre o razón social"), "  Inversiones   Duarte ");
    await userEvent.type(screen.getByLabelText("Correo"), " contabilidad@duarte.ec ");
    await userEvent.click(screen.getByRole("checkbox", { name: "usar siempre estos datos" }));
    await userEvent.click(screen.getByRole("button", { name: "guardar y usar" }));
    expect(onSubmit).toHaveBeenCalledWith({ ruc: "1791122334001", name: "Inversiones Duarte", email: "contabilidad@duarte.ec" }, true);
  });

  it("al editar llega relleno, guarda dirección y teléfono y se puede cancelar", async () => {
    const onCancel = vi.fn();
    const onSubmit = renderForm({ initial: { ruc: "1791122334001", name: "Inversiones Duarte", email: "contabilidad@duarte.ec", address: "Av. Amazonas", phone: null }, submitLabel: "guardar cambios", onCancel });
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Teléfono (opcional)"), "0991234567");
    await userEvent.click(screen.getByRole("button", { name: "guardar cambios" }));
    expect(onSubmit).toHaveBeenCalledWith({ ruc: "1791122334001", name: "Inversiones Duarte", email: "contabilidad@duarte.ec", address: "Av. Amazonas", phone: "0991234567" }, false);
    await userEvent.click(screen.getByRole("button", { name: "cancelar" }));
    expect(onCancel).toHaveBeenCalled();
  });

  it("mientras guarda no deja reenviar y muestra el error del servidor", async () => {
    const onSubmit = renderForm({ submitting: true, error: "Ya tienes guardados estos datos" });
    expect(screen.getByRole("button", { name: "Guardando…" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("Ya tienes guardados estos datos");
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
