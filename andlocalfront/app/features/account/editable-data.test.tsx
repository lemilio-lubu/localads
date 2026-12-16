import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { authUser } from "../../../test/fixtures-clientes";
import { AccountUserContext } from "../../lib/account-user";
import type { AuthUser } from "../../lib/auth-api";
import { changeMyEmail, renameMe } from "../../lib/profile-api";
import EditableData from "./editable-data";

vi.mock("../../lib/profile-api", () => ({ changeMyEmail: vi.fn(), renameMe: vi.fn() }));

function setup(user: AuthUser = authUser()) {
  const reload = vi.fn().mockResolvedValue(undefined);
  render(<AccountUserContext value={{ user, reload }}><EditableData /></AccountUserContext>);
  return { reload };
}

const save = () => screen.getByRole("button", { name: "guardar" });

beforeEach(() => vi.resetAllMocks());

describe("EditableData: qué puede cambiar cada rol", () => {
  it("un cliente no cambia nada aquí: todo con candado y se le dice a quién pedirlo", () => {
    setup(authUser({ role: "CLIENT", username: "facturas@migo.ec", displayName: "Migo Norte" }));
    expect(screen.getByText("Migo Norte")).toBeInTheDocument();
    expect(screen.getByText("correo de acceso")).toBeInTheDocument();
    expect(screen.getAllByRole("img", { name: "No se puede cambiar aquí" })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /editar/ })).not.toBeInTheDocument();
    expect(screen.getByText("Para cambiar estos datos, escríbele a tu gestor.")).toBeInTheDocument();
  });

  it("un gestor cambia su nombre, no su correo", () => {
    setup(authUser({ role: "GESTOR", username: "ana@and.ec" }));
    expect(screen.getByRole("button", { name: "editar nombre" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "editar correo de acceso" })).not.toBeInTheDocument();
    expect(screen.getByText("Para cambiar tu correo, pídeselo a un administrador.")).toBeInTheDocument();
  });

  it("un admin cambia ambos; con un usuario sin @ lo llama «usuario de acceso»", () => {
    setup(authUser({ username: "admin" }));
    expect(screen.getByRole("button", { name: "editar nombre" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "editar usuario de acceso" })).toBeInTheDocument();
    expect(screen.queryByText(/escríbele a tu gestor|pídeselo a un administrador/)).not.toBeInTheDocument();
  });
});

describe("EditableData: cambiar el nombre", () => {
  it("abre con el nombre actual y el foco puesto; un nombre vacío no se envía", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "editar nombre" }));
    const input = screen.getByRole("textbox", { name: "Nombre" });
    expect(input).toHaveValue("Lucía Admin");
    expect(input).toHaveFocus();
    await userEvent.clear(input);
    await userEvent.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("Escribe el nombre.");
    expect(renameMe).not.toHaveBeenCalled();
    await userEvent.type(input, "L");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("El nombre debe tener entre 2 y 80 caracteres.");
  });

  it("guardar envía el nombre, recarga el usuario y lo confirma", async () => {
    vi.mocked(renameMe).mockResolvedValue(undefined);
    const { reload } = setup();
    await userEvent.click(screen.getByRole("button", { name: "editar nombre" }));
    await userEvent.clear(screen.getByRole("textbox", { name: "Nombre" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Nombre" }), "Lucía Pérez");
    await userEvent.click(save());
    expect(renameMe).toHaveBeenCalledWith("Lucía Pérez");
    expect(await screen.findByRole("status")).toHaveTextContent("Nombre guardado.");
    expect(reload).toHaveBeenCalledOnce();
    expect(screen.queryByRole("textbox", { name: "Nombre" })).not.toBeInTheDocument();
  });

  it("mientras guarda todo se bloquea y dice «guardando…»", async () => {
    vi.mocked(renameMe).mockReturnValue(new Promise(() => undefined));
    setup();
    await userEvent.click(screen.getByRole("button", { name: "editar nombre" }));
    await userEvent.click(save());
    expect(screen.getByRole("button", { name: "guardando…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "cancelar" })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "Nombre" })).toBeDisabled();
  });

  it("si la API falla, el error queda en el formulario y se puede reintentar", async () => {
    vi.mocked(renameMe).mockRejectedValueOnce(new Error("Nombre no permitido")).mockRejectedValueOnce("x");
    setup();
    await userEvent.click(screen.getByRole("button", { name: "editar nombre" }));
    await userEvent.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("Nombre no permitido");
    expect(save()).toBeEnabled();
    await userEvent.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("No fue posible guardar el cambio");
  });

  it("cancelar o Escape cierran sin guardar", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "editar nombre" }));
    await userEvent.click(screen.getByRole("button", { name: "cancelar" }));
    expect(screen.queryByRole("textbox", { name: "Nombre" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "editar nombre" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("textbox", { name: "Nombre" })).not.toBeInTheDocument();
    expect(renameMe).not.toHaveBeenCalled();
  });
});

describe("EditableData: cambiar el correo de acceso", () => {
  it("parte del correo actual; pide correo válido y la contraseña antes de enviar", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "editar correo de acceso" }));
    const email = screen.getByRole("textbox", { name: "Correo de acceso" });
    expect(email).toHaveValue("admin@and.ec");
    expect(email).toHaveFocus();
    expect(screen.getByText("Con este correo entras. Revísalo bien antes de guardar.")).toBeInTheDocument();
    await userEvent.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("Escribe tu contraseña para confirmar.");
    await userEvent.clear(email);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("Escribe el correo.");
    await userEvent.type(email, "nuevo@");
    await userEvent.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("El correo no es válido.");
    expect(changeMyEmail).not.toHaveBeenCalled();
  });

  it("con un usuario sin @ el campo arranca vacío", async () => {
    setup(authUser({ username: "admin" }));
    await userEvent.click(screen.getByRole("button", { name: "editar usuario de acceso" }));
    expect(screen.getByRole("textbox", { name: "Correo de acceso" })).toHaveValue("");
  });

  it("guardar envía correo y contraseña, recarga y avisa de que se entra con el nuevo", async () => {
    vi.mocked(changeMyEmail).mockResolvedValue(undefined);
    const { reload } = setup();
    await userEvent.click(screen.getByRole("button", { name: "editar correo de acceso" }));
    await userEvent.clear(screen.getByRole("textbox", { name: "Correo de acceso" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Correo de acceso" }), "lucia@and.ec");
    await userEvent.type(screen.getByLabelText("Tu contraseña"), "clave-de-prueba");
    await userEvent.click(save());
    expect(changeMyEmail).toHaveBeenCalledWith("lucia@and.ec", "clave-de-prueba");
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(await screen.findByRole("status")).toHaveTextContent("Correo guardado. La próxima vez entra con el nuevo.");
  });

  it("el error de la API (contraseña incorrecta) se muestra y se borra al escribirla de nuevo", async () => {
    vi.mocked(changeMyEmail).mockRejectedValue(new Error("La contraseña no es correcta"));
    setup();
    await userEvent.click(screen.getByRole("button", { name: "editar correo de acceso" }));
    await userEvent.type(screen.getByLabelText("Tu contraseña"), "mala");
    await userEvent.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("La contraseña no es correcta");
    await userEvent.type(screen.getByLabelText("Tu contraseña"), "x");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("abrir otra edición borra el aviso anterior; Escape y cancelar cierran", async () => {
    vi.mocked(renameMe).mockResolvedValue(undefined);
    setup();
    await userEvent.click(screen.getByRole("button", { name: "editar nombre" }));
    await userEvent.click(save());
    expect(await screen.findByRole("status")).toHaveTextContent("Nombre guardado.");
    await userEvent.click(screen.getByRole("button", { name: "editar correo de acceso" }));
    expect(screen.getByRole("status")).toHaveTextContent("");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("textbox", { name: "Correo de acceso" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "editar correo de acceso" }));
    await userEvent.click(screen.getByRole("button", { name: "cancelar" }));
    expect(screen.queryByRole("textbox", { name: "Correo de acceso" })).not.toBeInTheDocument();
  });
});
