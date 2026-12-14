import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { confirmMfaEnrollment, disableMfa, getMfaStatus, startMfaEnrollment } from "../../lib/auth-api";
import MfaSettings from "./mfa-settings";

vi.mock("../../lib/auth-api", () => ({ confirmMfaEnrollment: vi.fn(), disableMfa: vi.fn(), getMfaStatus: vi.fn(), startMfaEnrollment: vi.fn(), verifyMfa: vi.fn() }));

const enabled = (recoveryCodesLeft = 8) => vi.mocked(getMfaStatus).mockResolvedValue({ enabled: true, recoveryCodesLeft });
const disabled = () => vi.mocked(getMfaStatus).mockResolvedValue({ enabled: false, recoveryCodesLeft: 0 });

beforeEach(() => vi.resetAllMocks());

describe("MfaSettings: el doble factor en «mi cuenta»", () => {
  it("mientras consulta solo enseña el título, ocupado", () => {
    vi.mocked(getMfaStatus).mockReturnValue(new Promise(() => undefined));
    render(<MfaSettings />);
    expect(screen.getByRole("region", { name: "Doble factor" })).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("si no puede consultarlo lo dice", async () => {
    vi.mocked(getMfaStatus).mockRejectedValueOnce(new Error("Sin conexión"));
    render(<MfaSettings />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Sin conexión");
  });

  it("un fallo sin mensaje cae en el genérico", async () => {
    vi.mocked(getMfaStatus).mockRejectedValueOnce("x");
    render(<MfaSettings />);
    expect(await screen.findByRole("alert")).toHaveTextContent("No fue posible consultar el doble factor");
  });

  it("apagado explica que es opcional y ofrece activarlo", async () => {
    disabled();
    render(<MfaSettings />);
    expect(await screen.findByText("Opcional. Con él, tu contraseña sola no basta para entrar en tu cuenta.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "activar doble factor" })).toBeInTheDocument();
  });

  it("activo dice cuántos códigos de recuperación quedan, en singular con uno", async () => {
    enabled(1);
    const { unmount } = render(<MfaSettings />);
    expect(await screen.findByText("Activo. Al entrar te pedimos un código de tu app. Te queda 1 código de recuperación.")).toBeInTheDocument();
    unmount();
    enabled(8);
    render(<MfaSettings />);
    expect(await screen.findByText("Activo. Al entrar te pedimos un código de tu app. Te quedan 8 códigos de recuperación.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "quitar doble factor" })).toBeInTheDocument();
  });

  it("activarlo pasa por el alta y, al terminar, queda activo con 10 códigos", async () => {
    disabled();
    vi.mocked(startMfaEnrollment).mockResolvedValue({ secret: "JBSWY3DPEHPK3PXP", otpauthUri: "otpauth://totp/AND:ana?secret=JBSWY3DPEHPK3PXP" });
    vi.mocked(confirmMfaEnrollment).mockResolvedValue({ recoveryCodes: ["aaaaa-11111"] } as never);
    render(<MfaSettings />);
    await userEvent.click(await screen.findByRole("button", { name: "activar doble factor" }));
    expect(screen.getByRole("heading", { level: 2, name: "Protege tu cuenta" })).toBeInTheDocument();
    await screen.findByRole("img", { name: "Código QR para tu app de autenticación" });
    await userEvent.type(screen.getByRole("textbox", { name: "Código que muestra la app" }), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Activar" }));
    await userEvent.click(await screen.findByRole("checkbox", { name: "Los guardé en un lugar seguro" }));
    await userEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(screen.getByRole("status")).toHaveTextContent("Doble factor activado.");
    expect(screen.getByText(/Te quedan 10 códigos de recuperación/)).toBeInTheDocument();
  });

  it("cancelar el alta vuelve sin cambiar nada", async () => {
    disabled();
    vi.mocked(startMfaEnrollment).mockReturnValue(new Promise(() => undefined));
    render(<MfaSettings />);
    await userEvent.click(await screen.findByRole("button", { name: "activar doble factor" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByRole("button", { name: "activar doble factor" })).toBeInTheDocument();
  });
});

describe("MfaSettings: quitar el doble factor", () => {
  async function openDisable() {
    enabled();
    render(<MfaSettings />);
    await userEvent.click(await screen.findByRole("button", { name: "quitar doble factor" }));
  }

  it("pide la contraseña y un código; sin ellos no envía nada", async () => {
    await openDisable();
    expect(screen.getByLabelText("Contraseña")).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "quitar doble factor" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Escribe tu contraseña y un código de tu app (o uno de recuperación).");
    await userEvent.type(screen.getByLabelText("Contraseña"), "clave-de-prueba");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox", { name: "Código de tu app o de recuperación" }), "   ");
    await userEvent.click(screen.getByRole("button", { name: "quitar doble factor" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(disableMfa).not.toHaveBeenCalled();
  });

  it("con ambos lo quita, enviando el código recortado, y lo confirma", async () => {
    vi.mocked(disableMfa).mockResolvedValue(undefined as never);
    vi.mocked(startMfaEnrollment).mockReturnValue(new Promise(() => undefined));
    await openDisable();
    await userEvent.type(screen.getByLabelText("Contraseña"), "clave-de-prueba");
    await userEvent.type(screen.getByRole("textbox", { name: "Código de tu app o de recuperación" }), " 123456 ");
    await userEvent.click(screen.getByRole("button", { name: "quitar doble factor" }));
    expect(disableMfa).toHaveBeenCalledWith("clave-de-prueba", "123456");
    expect(await screen.findByRole("status")).toHaveTextContent("Doble factor desactivado.");
    expect(screen.getByText("Opcional. Con él, tu contraseña sola no basta para entrar en tu cuenta.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "activar doble factor" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("el código se corta a 20 caracteres", async () => {
    await openDisable();
    await userEvent.type(screen.getByRole("textbox", { name: "Código de tu app o de recuperación" }), "x".repeat(25));
    expect(screen.getByRole("textbox", { name: "Código de tu app o de recuperación" })).toHaveValue("x".repeat(20));
  });

  it("mientras quita se bloquea; el error de la API se muestra y se borra al escribir", async () => {
    let fail!: (reason: unknown) => void;
    vi.mocked(disableMfa).mockReturnValueOnce(new Promise((_, reject) => { fail = reject; })).mockRejectedValueOnce("x");
    await openDisable();
    await userEvent.type(screen.getByLabelText("Contraseña"), "clave-de-prueba");
    await userEvent.type(screen.getByRole("textbox", { name: "Código de tu app o de recuperación" }), "123456");
    await userEvent.click(screen.getByRole("button", { name: "quitar doble factor" }));
    expect(screen.getByRole("button", { name: "quitando…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    fail(new Error("El código no es válido"));
    expect(await screen.findByRole("alert")).toHaveTextContent("El código no es válido");
    await userEvent.type(screen.getByRole("textbox", { name: "Código de tu app o de recuperación" }), "7");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "quitar doble factor" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("No fue posible quitar el doble factor"));
  });

  it("cancelar vuelve al estado activo", async () => {
    await openDisable();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByRole("button", { name: "quitar doble factor" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Contraseña")).not.toBeInTheDocument();
  });
});
