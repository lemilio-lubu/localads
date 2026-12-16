import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import LoginForm from "./login-form";

vi.mock("./lib/auth-api", () => ({ login: vi.fn() }));

const demoLine = () => screen.getByText(/Probar con una cuenta demo/);

describe("LoginForm: cuentas demo", () => {
  it("ofrece las cinco cuentas demo en orden, empresa incluida", () => {
    render(<LoginForm />);
    expect(within(demoLine()).getAllByRole("button").map((button) => button.textContent)).toEqual(["prepago", "pospago", "empresa", "gestor", "admin"]);
  });

  it.each([
    ["prepago", "prepago@andlocal.test"],
    ["pospago", "pospago@andlocal.test"],
    ["empresa", "empresa@andlocal.test"],
    ["gestor", "gestor@andlocal.test"],
    ["admin", "admin@andlocal.test"],
  ])("la cuenta %s rellena su correo y la clave de prueba", async (account, email) => {
    render(<LoginForm />);
    await userEvent.click(within(demoLine()).getByRole("button", { name: account }));
    expect(screen.getByLabelText("Correo")).toHaveValue(email);
    expect(screen.getByLabelText("Contraseña")).toHaveValue("1234");
  });
});
