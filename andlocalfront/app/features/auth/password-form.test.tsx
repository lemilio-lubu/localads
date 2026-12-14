import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { changePassword } from "../../lib/auth-api";
import PasswordForm from "./password-form";

vi.mock("../../lib/auth-api", () => ({ changePassword: vi.fn() }));

function setup(differentFrom: "actual" | "temporal" = "actual") {
  const onDone = vi.fn();
  render(<PasswordForm currentLabel={differentFrom === "actual" ? "Contraseña actual" : "Contraseña temporal"} differentFrom={differentFrom} onDone={onDone} />);
  return { onDone };
}

async function fill(current: string, next: string, repeated = next) {
  if (current) await userEvent.type(screen.getByLabelText(/Contraseña (actual|temporal)/), current);
  if (next) await userEvent.type(screen.getByLabelText("Contraseña nueva"), next);
  if (repeated) await userEvent.type(screen.getByLabelText("Repite la contraseña nueva"), repeated);
  await userEvent.click(screen.getByRole("button", { name: "cambiar contraseña" }));
}

const longPhrase = "una frase larga de prueba";

beforeEach(() => vi.resetAllMocks());

describe("PasswordForm: cambiar la contraseña", () => {
  it("el primer campo lleva el nombre que le da quien lo usa y el foco", () => {
    setup("temporal");
    expect(screen.getByLabelText("Contraseña temporal")).toHaveFocus();
    expect(screen.getByText("Al menos 12 caracteres, distinta de la temporal. Una frase de varias palabras funciona bien.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("");
  });

  it("una nueva de menos de 12 caracteres no se envía", async () => {
    setup();
    await fill("clave-vieja-1", "corta");
    expect(screen.getByRole("alert")).toHaveTextContent("La contraseña nueva necesita al menos 12 caracteres.");
    expect(changePassword).not.toHaveBeenCalled();
  });

  it("la nueva igual a la actual no se envía", async () => {
    setup();
    await fill(longPhrase, longPhrase);
    expect(screen.getByRole("alert")).toHaveTextContent("La contraseña nueva debe ser distinta de la actual.");
    expect(changePassword).not.toHaveBeenCalled();
  });

  it("si las dos nuevas no coinciden no se envía, y escribir borra el aviso", async () => {
    setup();
    await fill("clave-vieja-1", longPhrase, `${longPhrase}!`);
    expect(screen.getByRole("alert")).toHaveTextContent("Las dos contraseñas no coinciden.");
    expect(changePassword).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText("Repite la contraseña nueva"), "x");
    expect(screen.getByRole("alert")).toHaveTextContent("");
    await userEvent.click(screen.getByRole("button", { name: "cambiar contraseña" }));
    await userEvent.type(screen.getByLabelText("Contraseña nueva"), "x");
    expect(screen.getByRole("alert")).toHaveTextContent("");
    await userEvent.click(screen.getByRole("button", { name: "cambiar contraseña" }));
    await userEvent.type(screen.getByLabelText("Contraseña actual"), "x");
    expect(screen.getByRole("alert")).toHaveTextContent("");
  });

  it("válida, envía actual y nueva y avisa de que terminó", async () => {
    vi.mocked(changePassword).mockResolvedValue(undefined as never);
    const { onDone } = setup();
    await fill("clave-vieja-1", longPhrase);
    expect(changePassword).toHaveBeenCalledWith("clave-vieja-1", longPhrase);
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledOnce());
  });

  it("mientras guarda, el botón dice «guardando…» y está deshabilitado", async () => {
    vi.mocked(changePassword).mockReturnValue(new Promise(() => undefined));
    setup();
    await fill("clave-vieja-1", longPhrase);
    expect(screen.getByRole("button", { name: "guardando…" })).toBeDisabled();
  });

  it("el error de la API (contraseña común, actual incorrecta) se muestra y se puede reintentar", async () => {
    vi.mocked(changePassword).mockRejectedValueOnce(new Error("La contraseña actual no es correcta")).mockRejectedValueOnce("x");
    const { onDone } = setup();
    await fill("clave-vieja-1", longPhrase);
    expect(await screen.findByText("La contraseña actual no es correcta")).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "cambiar contraseña" }));
    expect(await screen.findByText("No fue posible cambiar la contraseña")).toBeInTheDocument();
  });

  /* Regresión: desde el primer acceso se compara con la temporal y el aviso
     hablaba de «la actual». */
  it("en el primer acceso, repetir la temporal avisa de que debe ser distinta de la temporal", async () => {
    setup("temporal");
    await fill(longPhrase, longPhrase);
    expect(screen.getByRole("alert")).toHaveTextContent("La contraseña nueva debe ser distinta de la temporal.");
  });
});
