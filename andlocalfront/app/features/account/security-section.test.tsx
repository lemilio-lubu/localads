import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter as routerOf } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { changePassword, getMfaStatus } from "../../lib/auth-api";
import SecuritySection from "./security-section";

vi.mock("../../lib/auth-api", () => ({ changePassword: vi.fn(), confirmMfaEnrollment: vi.fn(), disableMfa: vi.fn(), getMfaStatus: vi.fn(), startMfaEnrollment: vi.fn(), verifyMfa: vi.fn() }));

/* El router simulado de test/setup.ts: el mismo objeto en cada llamada. */
const router = routerOf();

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getMfaStatus).mockResolvedValue({ enabled: false, recoveryCodesLeft: 0 });
});

describe("SecuritySection: contraseña y doble factor", () => {
  it("el formulario de contraseña solo aparece al pedirlo, y el botón dice si está abierto", async () => {
    render(<SecuritySection />);
    expect(screen.getByRole("heading", { name: "Seguridad" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "activar doble factor" })).toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "cambiar" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("aria-controls", "password-form");
    expect(screen.queryByLabelText("Contraseña actual")).not.toBeInTheDocument();
    await userEvent.click(toggle);
    expect(screen.getByRole("button", { name: "cancelar" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText("Contraseña actual")).toHaveFocus();
    expect(screen.getByText("Al menos 12 caracteres, distinta de la actual. Una frase de varias palabras funciona bien.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "cancelar" }));
    expect(screen.queryByLabelText("Contraseña actual")).not.toBeInTheDocument();
  });

  it("al cambiarla se cierran las sesiones: solo queda volver a entrar", async () => {
    vi.mocked(changePassword).mockResolvedValue(undefined as never);
    render(<SecuritySection />);
    await userEvent.click(screen.getByRole("button", { name: "cambiar" }));
    await userEvent.type(screen.getByLabelText("Contraseña actual"), "clave-de-prueba-1");
    await userEvent.type(screen.getByLabelText("Contraseña nueva"), "una frase larga de prueba");
    await userEvent.type(screen.getByLabelText("Repite la contraseña nueva"), "una frase larga de prueba");
    await userEvent.click(screen.getByRole("button", { name: "cambiar contraseña" }));
    expect(await screen.findByRole("heading", { name: "Contraseña actualizada" })).toBeInTheDocument();
    expect(screen.getByText("Se cerraron las sesiones abiertas. Entra de nuevo con tu contraseña.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Doble factor" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "ir a iniciar sesión" }));
    expect(router.replace).toHaveBeenCalledWith("/");
  });
});
