import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import CredentialsModal from "./credentials-modal";

/* La clave temporal sale una sola vez: cerrar exige marcar «ya la guardé». */
function setup(username = "ana@migo.ec") {
  const user = userEvent.setup();
  const write = vi.spyOn(navigator.clipboard, "writeText");
  const onClose = vi.fn();
  const view = render(<CredentialsModal credentials={{ username, temporaryPassword: "Temp-1234" }} title="Acceso creado" onClose={onClose} />);
  return { ...view, user, write, onClose };
}

describe("CredentialsModal: la clave temporal que no vuelve a salir", () => {
  it("sin credenciales no hay diálogo", () => {
    render(<CredentialsModal credentials={null} title="Acceso creado" onClose={vi.fn()} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("con un correo, la etiqueta dice correo y avisa de que no se vuelve a mostrar", () => {
    setup();
    expect(screen.getByRole("dialog", { name: "Acceso creado" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Esta contraseña no se vuelve a mostrar. Cópiala y entrégasela ahora.");
    expect(screen.getByText("correo")).toBeInTheDocument();
    expect(screen.getByText("ana@migo.ec")).toBeInTheDocument();
    expect(screen.getByText("Temp-1234")).toBeInTheDocument();
  });

  it("con un nombre de usuario, la etiqueta dice usuario", () => {
    setup("gestor.ana");
    expect(screen.getByText("usuario")).toBeInTheDocument();
    expect(screen.queryByText("correo")).not.toBeInTheDocument();
  });

  it("copiar pone usuario y clave en el portapapeles y lo anuncia", async () => {
    const { user, write } = setup("gestor.ana");
    await user.click(screen.getByRole("button", { name: "copiar credenciales" }));
    expect(write).toHaveBeenCalledWith("usuario: gestor.ana\ncontraseña temporal: Temp-1234");
    expect(screen.getByRole("button", { name: "copiado" })).toBeInTheDocument();
    expect(screen.getByText("Credenciales copiadas al portapapeles")).toBeInTheDocument();
  });

  it("si el portapapeles se niega, no rompe: sigue ofreciendo copiar", async () => {
    const { user, write } = setup();
    write.mockRejectedValueOnce(new Error("sin permiso"));
    await user.click(screen.getByRole("button", { name: "copiar credenciales" }));
    expect(screen.getByRole("button", { name: "copiar credenciales" })).toBeInTheDocument();
    expect(screen.queryByText("Credenciales copiadas al portapapeles")).not.toBeInTheDocument();
  });

  it("cerrar está deshabilitado hasta marcar que ya la guardó", async () => {
    const { user, onClose } = setup();
    const done = screen.getByRole("button", { name: "cerrar" });
    expect(done).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: "ya la guardé" }));
    expect(done).toBeEnabled();
    await user.click(done);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("al cerrar y volver a abrir, la confirmación y el copiado empiezan de cero", async () => {
    const { user, rerender } = setup();
    await user.click(screen.getByRole("button", { name: "copiar credenciales" }));
    await user.click(screen.getByRole("checkbox", { name: "ya la guardé" }));
    await user.keyboard("{Escape}");
    rerender(<CredentialsModal credentials={null} title="Acceso creado" onClose={vi.fn()} />);
    rerender(<CredentialsModal credentials={{ username: "otro@migo.ec", temporaryPassword: "X" }} title="Acceso creado" onClose={vi.fn()} />);
    expect(screen.getByRole("checkbox", { name: "ya la guardé" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "copiar credenciales" })).toBeInTheDocument();
  });
});
