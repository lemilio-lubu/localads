import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { authUser } from "../../../test/fixtures-clientes";
import { confirmMfaEnrollment, startMfaEnrollment, verifyMfa } from "../../lib/auth-api";
import { MfaEnrollment, MfaVerify } from "./mfa-panel";

vi.mock("../../lib/auth-api", () => ({ confirmMfaEnrollment: vi.fn(), startMfaEnrollment: vi.fn(), verifyMfa: vi.fn() }));

const look = { headingClassName: "heading" };
const step = { kind: "mfa" as const, challengeToken: "reto-1" };
const codes = ["aaaaa-11111", "bbbbb-22222"];

beforeAll(() => {
  URL.createObjectURL = vi.fn(() => "blob:codigos");
  URL.revokeObjectURL = vi.fn();
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(startMfaEnrollment).mockResolvedValue({ secret: "JBSWY3DPEHPK3PXP", otpauthUri: "otpauth://totp/AND:ana?secret=JBSWY3DPEHPK3PXP" });
});

describe("MfaVerify: el código del segundo paso del login", () => {
  function setup(titleAs?: "h1" | "h2") {
    const onDone = vi.fn();
    const onCancel = vi.fn();
    render(<MfaVerify step={step} {...look} titleAs={titleAs} onDone={onDone} onCancel={onCancel} />);
    return { onDone, onCancel };
  }

  it("pide los 6 dígitos de la app, con el foco puesto, y es el título de la página", () => {
    setup();
    expect(screen.getByRole("heading", { level: 1, name: "Verificación en dos pasos" })).toHaveAttribute("id", "login-title");
    expect(screen.getByText("Escribe el código de 6 dígitos de tu app de autenticación.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Código" })).toHaveFocus();
  });

  it("como h2 no se anuncia como título de la página", () => {
    setup("h2");
    expect(screen.getByRole("heading", { level: 2, name: "Verificación en dos pasos" })).not.toHaveAttribute("id");
  });

  it("solo admite dígitos, como mucho 6, y los agrupa de tres", async () => {
    setup();
    await userEvent.type(screen.getByRole("textbox", { name: "Código" }), "12a3 4-5678");
    expect(screen.getByRole("textbox", { name: "Código" })).toHaveValue("123 456");
  });

  it("incompleto no se envía", async () => {
    setup();
    await userEvent.type(screen.getByRole("textbox", { name: "Código" }), "123");
    await userEvent.click(screen.getByRole("button", { name: "Verificar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Escribe los 6 dígitos.");
    expect(verifyMfa).not.toHaveBeenCalled();
    await userEvent.type(screen.getByRole("textbox", { name: "Código" }), "4");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("completo envía el reto y el código, y entrega el resultado", async () => {
    const result = { user: authUser() };
    vi.mocked(verifyMfa).mockResolvedValue(result);
    const { onDone } = setup();
    await userEvent.type(screen.getByRole("textbox", { name: "Código" }), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Verificar" }));
    expect(verifyMfa).toHaveBeenCalledWith("reto-1", "123456");
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(result));
  });

  it("mientras verifica todo se bloquea y dice «Verificando…»", async () => {
    vi.mocked(verifyMfa).mockReturnValue(new Promise(() => undefined));
    setup();
    await userEvent.type(screen.getByRole("textbox", { name: "Código" }), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Verificar" }));
    expect(screen.getByRole("button", { name: "Verificando…" })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "Código" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Volver" })).toBeDisabled();
  });

  it("un código rechazado por la API se muestra y se puede reintentar", async () => {
    vi.mocked(verifyMfa).mockRejectedValueOnce(new Error("El código no es válido")).mockRejectedValueOnce("x");
    setup();
    await userEvent.type(screen.getByRole("textbox", { name: "Código" }), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Verificar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("El código no es válido");
    await userEvent.click(screen.getByRole("button", { name: "Verificar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No fue posible verificar el código");
  });

  it("con un código de recuperación cambia el texto y exige los 10 caracteres", async () => {
    vi.mocked(verifyMfa).mockResolvedValue({ user: authUser(), recoveryCodesLeft: 9 });
    setup();
    await userEvent.type(screen.getByRole("textbox", { name: "Código" }), "12");
    await userEvent.click(screen.getByRole("button", { name: "Usar un código de recuperación" }));
    const input = screen.getByRole("textbox", { name: "Código de recuperación" });
    expect(input).toHaveValue("");
    expect(screen.getByText("Escribe uno de los códigos de recuperación que guardaste. Cada uno sirve una sola vez.")).toBeInTheDocument();
    await userEvent.type(input, "abcde-1234");
    await userEvent.click(screen.getByRole("button", { name: "Verificar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Escribe el código de recuperación completo.");
    await userEvent.type(input, "5");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Usar el código de la app" }));
    expect(screen.getByRole("textbox", { name: "Código" })).toHaveValue("");
    await userEvent.click(screen.getByRole("button", { name: "Usar un código de recuperación" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Código de recuperación" }), "abcde-12345");
    await userEvent.click(screen.getByRole("button", { name: "Verificar" }));
    expect(verifyMfa).toHaveBeenCalledWith("reto-1", "abcde-12345");
  });

  it("el código de recuperación se corta a 20 caracteres", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Usar un código de recuperación" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Código de recuperación" }), "x".repeat(25));
    expect(screen.getByRole("textbox", { name: "Código de recuperación" })).toHaveValue("x".repeat(20));
  });

  it("volver cancela el segundo paso", async () => {
    const { onCancel } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Volver" }));
    expect(onCancel).toHaveBeenCalledOnce();
  });
});

describe("MfaEnrollment: activar el doble factor", () => {
  function setup() {
    const onFinished = vi.fn();
    const onSkip = vi.fn();
    render(<MfaEnrollment {...look} titleAs="h2" intro="Escanea el código con tu app." skipLabel="Cancelar" onFinished={onFinished} onSkip={onSkip} />);
    return { onFinished, onSkip };
  }

  async function enable() {
    vi.mocked(confirmMfaEnrollment).mockResolvedValue({ recoveryCodes: codes } as never);
    const view = setup();
    await screen.findByRole("img", { name: "Código QR para tu app de autenticación" });
    await userEvent.type(screen.getByRole("textbox", { name: "Código que muestra la app" }), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Activar" }));
    await screen.findByRole("heading", { name: "Guarda tus códigos de recuperación" });
    return view;
  }

  it("mientras prepara el QR no deja activar", () => {
    vi.mocked(startMfaEnrollment).mockReturnValue(new Promise(() => undefined));
    setup();
    expect(screen.getByRole("heading", { level: 2, name: "Protege tu cuenta" })).toBeInTheDocument();
    expect(screen.getByText("Escanea el código con tu app.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Activar" })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "Código que muestra la app" })).toBeDisabled();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("enseña el QR dibujado aquí y la clave entera en grupos de cuatro", async () => {
    setup();
    const qr = await screen.findByRole("img", { name: "Código QR para tu app de autenticación" });
    expect(qr.getAttribute("src")).toMatch(/^data:image\/png;base64,/);
    expect(screen.getByText("JBSW Y3DP EHPK 3PXP")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Activar" })).toBeEnabled();
  });

  it("copiar la clave la deja en el portapapeles; si no se puede, lo dice", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(await screen.findByRole("button", { name: "copiar clave" }));
    expect(await navigator.clipboard.readText()).toBe("JBSWY3DPEHPK3PXP");
    expect(screen.getByRole("button", { name: "copiada" })).toBeInTheDocument();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denegado"));
    await user.click(screen.getByRole("button", { name: "copiada" }));
    expect(await screen.findByRole("button", { name: "no se pudo copiar" })).toBeInTheDocument();
  });

  it("si no se puede preparar, lo dice en lugar del QR", async () => {
    vi.mocked(startMfaEnrollment).mockRejectedValueOnce(new Error("Ya tienes el doble factor activo"));
    setup();
    expect(await screen.findByRole("alert")).toHaveTextContent("Ya tienes el doble factor activo");
    expect(screen.queryByText("¿No puedes escanearlo? Escribe esta clave en la app:")).not.toBeInTheDocument();
  });

  it("un fallo al preparar sin mensaje cae en el genérico", async () => {
    vi.mocked(startMfaEnrollment).mockRejectedValueOnce("x");
    setup();
    expect(await screen.findByRole("alert")).toHaveTextContent("No fue posible preparar el doble factor");
  });

  it("un código incompleto no se envía", async () => {
    setup();
    await screen.findByRole("img");
    await userEvent.type(screen.getByRole("textbox", { name: "Código que muestra la app" }), "12345");
    await userEvent.click(screen.getByRole("button", { name: "Activar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Escribe los 6 dígitos que muestra la app.");
    expect(confirmMfaEnrollment).not.toHaveBeenCalled();
    await userEvent.type(screen.getByRole("textbox", { name: "Código que muestra la app" }), "6");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("mientras activa dice «Activando…»; un código rechazado se muestra", async () => {
    let fail!: (reason: unknown) => void;
    vi.mocked(confirmMfaEnrollment).mockReturnValueOnce(new Promise((_, reject) => { fail = reject; })).mockRejectedValueOnce("x");
    setup();
    await screen.findByRole("img");
    await userEvent.type(screen.getByRole("textbox", { name: "Código que muestra la app" }), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Activar" }));
    expect(confirmMfaEnrollment).toHaveBeenCalledWith("123456");
    expect(screen.getByRole("button", { name: "Activando…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    fail(new Error("El código no es válido"));
    expect(await screen.findByRole("alert")).toHaveTextContent("El código no es válido");
    await userEvent.click(screen.getByRole("button", { name: "Activar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No fue posible activar el doble factor");
  });

  it("la salida la pone quien lo usa", async () => {
    const { onSkip } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onSkip).toHaveBeenCalledOnce();
  });

  it("tras activar enseña los códigos de recuperación y no deja seguir sin confirmar que se guardaron", async () => {
    const { onFinished } = await enable();
    const list = screen.getByRole("list", { name: "Códigos de recuperación" });
    expect(list).toHaveTextContent("aaaaa-11111");
    expect(list).toHaveTextContent("bbbbb-22222");
    await userEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Confirma que guardaste los códigos antes de continuar.");
    expect(onFinished).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("checkbox", { name: "Los guardé en un lugar seguro" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(onFinished).toHaveBeenCalledOnce();
  });

  it("los códigos se pueden copiar todos juntos; si falla, lo dice", async () => {
    const user = userEvent.setup();
    await enable();
    await user.click(screen.getByRole("button", { name: "copiar" }));
    expect(await navigator.clipboard.readText()).toBe("aaaaa-11111\nbbbbb-22222");
    expect(screen.getByRole("button", { name: "copiados" })).toBeInTheDocument();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denegado"));
    await user.click(screen.getByRole("button", { name: "copiados" }));
    expect(await screen.findByRole("button", { name: "no se pudo copiar" })).toBeInTheDocument();
  });

  it("descargar baja un .txt con los códigos", async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { /* sin navegar */ });
    await enable();
    await userEvent.click(screen.getByRole("button", { name: "descargar" }));
    expect(click).toHaveBeenCalledOnce();
    const link = click.mock.contexts[0] as HTMLAnchorElement;
    expect(link.download).toBe("andlocalads-codigos-de-recuperacion.txt");
    expect(link.href).toBe("blob:codigos");
    const blob = vi.mocked(URL.createObjectURL).mock.calls.at(-1)![0] as Blob;
    expect(await blob.text()).toBe("Códigos de recuperación de AND Local Ads\nCada código sirve una sola vez.\n\naaaaa-11111\nbbbbb-22222\n");
  });
});
