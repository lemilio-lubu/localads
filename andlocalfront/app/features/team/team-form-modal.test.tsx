import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { teamMember } from "../../../test/fixtures-clientes";
import { createTeamMember, type TeamMemberWithCredentials } from "../../lib/team-api";
import TeamFormModal from "./team-form-modal";

vi.mock("../../lib/team-api", () => ({ createTeamMember: vi.fn() }));

function setup(open = true) {
  const onClose = vi.fn();
  const onCreated = vi.fn();
  render(<TeamFormModal open={open} onClose={onClose} onCreated={onCreated} />);
  return { onClose, onCreated };
}

const field = (name: string) => screen.getByRole("textbox", { name });
const create = () => screen.getByRole("button", { name: "Crear cuenta" });
const withCredentials = (): TeamMemberWithCredentials => ({ ...teamMember({ id: "g9" }), credentials: { username: "marta@and.ec", temporaryPassword: "temporal" } });

beforeEach(() => vi.resetAllMocks());

describe("TeamFormModal: nueva cuenta del equipo", () => {
  it("cerrado no pinta nada", () => {
    setup(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("arranca como gestor y avisa de la contraseña temporal", () => {
    setup();
    expect(screen.getByRole("heading", { name: "Nueva cuenta" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Gestor/ })).toBeChecked();
    expect(screen.getByText("Se generará una contraseña temporal que verás una sola vez.")).toBeInTheDocument();
  });

  it("crear vacío marca nombre y correo, lleva el foco al primero y no envía nada", async () => {
    setup();
    await userEvent.click(create());
    expect(field("Nombre")).toHaveAccessibleDescription("Escribe el nombre.");
    expect(field("Correo")).toHaveAccessibleDescription("Escribe el correo.");
    expect(field("Nombre")).toHaveAttribute("aria-invalid", "true");
    expect(createTeamMember).not.toHaveBeenCalled();
    await waitFor(() => expect(field("Nombre")).toHaveFocus());
  });

  it("cada campo muestra su error al salir de él, no mientras se escribe", async () => {
    setup();
    await userEvent.type(field("Nombre"), "M");
    expect(field("Nombre")).not.toHaveAttribute("aria-invalid", "true");
    await userEvent.tab();
    expect(field("Nombre")).toHaveAccessibleDescription("El nombre debe tener entre 2 y 80 caracteres.");
    await userEvent.type(field("Correo"), "marta@");
    await userEvent.tab();
    expect(field("Correo")).toHaveAccessibleDescription("El correo no es válido.");
  });

  it("crear envía el nombre recortado, el correo y el rol elegido; luego deja el formulario limpio", async () => {
    const member = withCredentials();
    vi.mocked(createTeamMember).mockResolvedValue(member);
    const { onCreated, onClose } = setup();
    await userEvent.type(field("Nombre"), "  Marta Pérez ");
    await userEvent.type(field("Correo"), "marta@and.ec");
    await userEvent.click(screen.getByRole("radio", { name: /Administrador/ }));
    await userEvent.click(create());
    expect(createTeamMember).toHaveBeenCalledWith({ username: "marta@and.ec", name: "Marta Pérez", role: "ADMIN" });
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(member));
    expect(onClose).not.toHaveBeenCalled();
    expect(field("Nombre")).toHaveValue("");
    expect(field("Correo")).toHaveValue("");
    expect(screen.getByRole("radio", { name: /Gestor/ })).toBeChecked();
    expect(field("Nombre")).not.toHaveAttribute("aria-invalid", "true");
  });

  it("mientras crea, el botón dice «Creando…» y está deshabilitado", async () => {
    vi.mocked(createTeamMember).mockReturnValue(new Promise(() => undefined));
    setup();
    await userEvent.type(field("Nombre"), "Marta");
    await userEvent.type(field("Correo"), "marta@and.ec");
    await userEvent.click(create());
    expect(screen.getByRole("button", { name: "Creando…" })).toBeDisabled();
  });

  it("el error de la API (correo ya usado) se muestra y se borra al escribir", async () => {
    vi.mocked(createTeamMember).mockRejectedValue(new Error("Ya existe una cuenta con ese correo"));
    const { onCreated } = setup();
    await userEvent.type(field("Nombre"), "Marta");
    await userEvent.type(field("Correo"), "marta@and.ec");
    await userEvent.click(create());
    expect(await screen.findByRole("alert")).toHaveTextContent("Ya existe una cuenta con ese correo");
    expect(onCreated).not.toHaveBeenCalled();
    expect(create()).toBeEnabled();
    await userEvent.type(field("Correo"), "x");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.click(create());
    await screen.findByRole("alert");
    await userEvent.type(field("Nombre"), "x");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("un fallo sin mensaje cae en el genérico", async () => {
    vi.mocked(createTeamMember).mockRejectedValue("x");
    setup();
    await userEvent.type(field("Nombre"), "Marta");
    await userEvent.type(field("Correo"), "marta@and.ec");
    await userEvent.click(create());
    expect(await screen.findByRole("alert")).toHaveTextContent("No fue posible crear la cuenta");
  });

  it("cancelar cierra", async () => {
    const { onClose } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
