import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminClient, authUser, teamMemberDetail } from "../../../test/fixtures-clientes";
import { getAdminClients } from "../../lib/admin-clients-api";
import { getCurrentUser } from "../../lib/auth-api";
import { assignClientManager, getTeamMember, resetTeamMemberMfa, updateTeamMember, type TeamMemberDetail } from "../../lib/team-api";
import TeamMemberModal from "./team-member-modal";

vi.mock("../../lib/team-api", async (importOriginal) => ({
  accessLabel: (await importOriginal<typeof import("../../lib/team-api")>()).accessLabel,
  assignClientManager: vi.fn(), getTeamMember: vi.fn(), resetTeamMemberMfa: vi.fn(), updateTeamMember: vi.fn(),
}));
vi.mock("../../lib/admin-clients-api", () => ({ getAdminClients: vi.fn() }));
vi.mock("../../lib/auth-api", () => ({ getCurrentUser: vi.fn() }));

function setup(memberId: string | null = "g1") {
  const props = { onClose: vi.fn(), onChanged: vi.fn(), onResetPassword: vi.fn(), onToggleStatus: vi.fn() };
  render(<TeamMemberModal memberId={memberId} {...props} />);
  return props;
}

async function open(member: TeamMemberDetail = teamMemberDetail()) {
  vi.mocked(getTeamMember).mockResolvedValue(member);
  const props = setup(member.id);
  await screen.findByRole("heading", { name: "Datos de la cuenta" });
  return props;
}

const field = (name: string) => screen.getByRole("textbox", { name });
const metric = (label: string) => screen.getByText(label, { selector: "small" }).parentElement?.querySelector("strong")?.textContent;
const save = () => screen.getByRole("button", { name: "guardar cambios" });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getCurrentUser).mockReturnValue(authUser({ userId: "u1" }));
});

describe("TeamMemberModal: cargar la ficha", () => {
  it("sin miembro no abre nada ni consulta", () => {
    setup(null);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(getTeamMember).not.toHaveBeenCalled();
  });

  it("mientras carga no hay datos; luego enseña la cuenta del gestor con su cartera y ventas", async () => {
    let finish!: (member: TeamMemberDetail) => void;
    vi.mocked(getTeamMember).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    setup("g1");
    expect(getTeamMember).toHaveBeenCalledWith("g1");
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    finish(teamMemberDetail());
    expect(await screen.findByRole("heading", { name: "Ana Torres" })).toBeInTheDocument();
    expect(screen.getByText((_, element) => element?.tagName === "SPAN" && element.textContent === "cuenta gestor")).toBeInTheDocument();
    expect(metric("cuentas")).toBe("2");
    expect(metric("ventas")).toBe("5");
    expect(metric("estado")).toBe("activo");
    expect(metric("acceso")).toBe("sin doble factor");
    expect(field("Nombre")).toHaveValue("Ana Torres");
    expect(field("Correo")).toHaveValue("ana@and.ec");
    expect(screen.getByRole("combobox", { name: "Rol" })).toHaveValue("GESTOR");
    const cartera = screen.getByRole("region", { name: "Cartera" });
    expect(within(cartera).getByRole("link", { name: "Migo Norte" })).toHaveAttribute("href", "/admin/clientes");
    expect(within(cartera).getByRole("link", { name: "Migo Sur" }).closest("li")).toHaveAttribute("data-inactive", "true");
    const ventas = screen.getByRole("region", { name: "Ventas" });
    expect(within(ventas).getByRole("link")).toHaveAttribute("href", "/admin/transacciones");
    expect(within(ventas).getByRole("link").textContent?.replace(/\s/g, " ")).toContain("+US$ 119,04");
    expect(save()).toBeDisabled();
  });

  it("un administrador no lleva cartera ni ventas", async () => {
    await open(teamMemberDetail({ role: "ADMIN", mustChangePassword: true, status: "INACTIVE" }));
    expect(metric("cuentas")).toBe("no aplica");
    expect(metric("ventas")).toBe("no aplica");
    expect(metric("estado")).toBe("inactivo");
    expect(metric("acceso")).toBe("clave temporal");
    expect(screen.getByText("Un administrador no lleva cartera propia.")).toBeInTheDocument();
    expect(screen.getByText("Las ventas se cuentan por cartera de gestor.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "vincular cliente" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "reactivar" })).toBeInTheDocument();
  });

  it("un gestor sin cartera ni ventas lo dice", async () => {
    await open(teamMemberDetail({ clients: [], sales: [] }));
    expect(screen.getByText("Sin clientes asignados.")).toBeInTheDocument();
    expect(screen.getByText("Todavía no hay recargas completadas en esta cartera.")).toBeInTheDocument();
  });

  it("una cuenta anterior, sin nombre y con usuario, lo explica en cada campo", async () => {
    await open(teamMemberDetail({ name: null, username: "ana" }));
    expect(screen.getByRole("heading", { name: "ana" })).toBeInTheDocument();
    expect(field("Nombre")).toHaveAccessibleDescription("Esta cuenta aún no tiene nombre. Se verá su correo hasta que se lo pongas.");
    expect(field("Correo")).toHaveAccessibleDescription("Esta cuenta aún entra con un usuario. Ponle un correo para que entre con él.");
  });

  it("si no carga lo dice, y reintentar vuelve a pedirla", async () => {
    vi.mocked(getTeamMember).mockRejectedValueOnce(new Error("Sin conexión")).mockResolvedValueOnce(teamMemberDetail());
    setup("g1");
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("heading", { name: "No se pudo cargar la cuenta" })).toBeInTheDocument();
    expect(alert).toHaveTextContent("Sin conexión");
    await userEvent.click(within(alert).getByRole("button", { name: "reintentar" }));
    expect(await screen.findByRole("heading", { name: "Ana Torres" })).toBeInTheDocument();
    expect(getTeamMember).toHaveBeenCalledTimes(2);
  });

  it("un fallo de carga sin mensaje cae en el genérico", async () => {
    vi.mocked(getTeamMember).mockRejectedValue("x");
    setup("g1");
    expect(await screen.findByRole("alert")).toHaveTextContent("No fue posible consultar la cuenta");
  });
});

describe("TeamMemberModal: editar los datos", () => {
  it("cambiar el rol activa guardar y envía correo y rol, sin nombre si no cambió", async () => {
    vi.mocked(updateTeamMember).mockResolvedValue(teamMemberDetail());
    const { onChanged } = await open();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Rol" }), "ADMIN");
    expect(save()).toBeEnabled();
    await userEvent.click(save());
    expect(updateTeamMember).toHaveBeenCalledWith("g1", { username: "ana@and.ec", role: "ADMIN" });
    expect(await screen.findByRole("status")).toHaveTextContent("Cambios guardados.");
    expect(onChanged).toHaveBeenCalledOnce();
    await waitFor(() => expect(getTeamMember).toHaveBeenCalledTimes(2));
  });

  it("un nombre nuevo se envía recortado", async () => {
    vi.mocked(updateTeamMember).mockResolvedValue(teamMemberDetail());
    await open();
    await userEvent.clear(field("Nombre"));
    await userEvent.type(field("Nombre"), " Ana María ");
    await userEvent.click(save());
    expect(updateTeamMember).toHaveBeenCalledWith("g1", { username: "ana@and.ec", name: "Ana María", role: "GESTOR" });
  });

  it("un nombre o un correo nuevos inválidos se marcan y no dejan guardar", async () => {
    await open();
    await userEvent.clear(field("Nombre"));
    await userEvent.type(field("Nombre"), "A");
    expect(field("Nombre")).toHaveAccessibleDescription("El nombre debe tener entre 2 y 80 caracteres.");
    expect(save()).toBeDisabled();
    await userEvent.clear(field("Nombre"));
    await userEvent.type(field("Nombre"), "Ana Torres");
    await userEvent.clear(field("Correo"));
    await userEvent.type(field("Correo"), "ana@");
    expect(field("Correo")).toHaveAccessibleDescription("El correo no es válido.");
    expect(save()).toBeDisabled();
  });

  it("una cuenta anterior cambia de rol sin que se le exija correo", async () => {
    vi.mocked(updateTeamMember).mockResolvedValue(teamMemberDetail());
    await open(teamMemberDetail({ name: null, username: "ana" }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Rol" }), "ADMIN");
    expect(field("Correo")).not.toHaveAttribute("aria-invalid", "true");
    await userEvent.click(save());
    expect(updateTeamMember).toHaveBeenCalledWith("g1", { username: "ana", role: "ADMIN" });
  });

  it("mientras guarda dice «guardando…»; si falla, el error de la API se muestra", async () => {
    let fail!: (reason: unknown) => void;
    vi.mocked(updateTeamMember).mockReturnValueOnce(new Promise((_, reject) => { fail = reject; })).mockRejectedValueOnce("x");
    const { onChanged } = await open();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Rol" }), "ADMIN");
    await userEvent.click(save());
    expect(screen.getByRole("button", { name: "guardando…" })).toBeDisabled();
    fail(new Error("Ya existe una cuenta con ese correo"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ya existe una cuenta con ese correo");
    expect(onChanged).not.toHaveBeenCalled();
    await userEvent.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("No fue posible completar la operación");
  });
});

describe("TeamMemberModal: acceso y baja", () => {
  it("restablecer la contraseña pide confirmar y lo resuelve la lista", async () => {
    const member = teamMemberDetail();
    const { onResetPassword } = await open(member);
    await userEvent.click(screen.getByRole("button", { name: "restablecer contraseña" }));
    expect(screen.getByText(/dejará de servir y se cerrarán sus sesiones/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onResetPassword).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "restablecer contraseña" }));
    await userEvent.click(screen.getByRole("button", { name: "Sí, restablecer" }));
    expect(onResetPassword).toHaveBeenCalledWith(member);
  });

  it("el doble factor de otro se puede restablecer tras confirmar", async () => {
    let finish!: () => void;
    vi.mocked(resetTeamMemberMfa).mockReturnValue(new Promise((resolve) => { finish = () => resolve(teamMemberDetail()); }));
    const { onChanged } = await open(teamMemberDetail({ mfaEnabled: true }));
    expect(metric("acceso")).toBe("doble factor");
    await userEvent.click(screen.getByRole("button", { name: "restablecer doble factor" }));
    expect(screen.getByText(/Se borrará el doble factor de/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Sí, restablecer" }));
    expect(resetTeamMemberMfa).toHaveBeenCalledWith("g1");
    expect(screen.getByRole("button", { name: "restableciendo…" })).toBeDisabled();
    finish();
    expect(await screen.findByRole("status")).toHaveTextContent("Doble factor restablecido. Puede volver a activarlo desde su cuenta.");
    expect(onChanged).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "restablecer contraseña" })).toBeInTheDocument();
  });

  it("cancelar el restablecimiento del doble factor no lo toca", async () => {
    await open(teamMemberDetail({ mfaEnabled: true }));
    await userEvent.click(screen.getByRole("button", { name: "restablecer doble factor" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(resetTeamMemberMfa).not.toHaveBeenCalled();
  });

  it("el propio doble factor no se ofrece: lo hace otro admin", async () => {
    vi.mocked(getCurrentUser).mockReturnValue(authUser({ userId: "g1" }));
    await open(teamMemberDetail({ mfaEnabled: true }));
    expect(screen.queryByRole("button", { name: "restablecer doble factor" })).not.toBeInTheDocument();
  });

  it("sin sesión conocida también se ofrece el doble factor", async () => {
    vi.mocked(getCurrentUser).mockReturnValue(null);
    await open(teamMemberDetail({ mfaEnabled: true }));
    expect(screen.getByRole("button", { name: "restablecer doble factor" })).toBeInTheDocument();
  });

  it("dar de baja lo resuelve la lista con el destino de la cartera", async () => {
    const member = teamMemberDetail();
    const { onToggleStatus } = await open(member);
    await userEvent.click(screen.getByRole("button", { name: "dar de baja" }));
    expect(onToggleStatus).toHaveBeenCalledWith(member);
  });
});

describe("TeamMemberModal: la cartera", () => {
  it("vincular abre la bandeja de clientes activos sin gestor y asigna el elegido", async () => {
    vi.mocked(getAdminClients).mockResolvedValue([
      adminClient({ id: "c7", name: "Libre", manager: null }),
      adminClient({ id: "c8", name: "Con gestor" }),
      adminClient({ id: "c9", name: "Inactivo", manager: null, status: "INACTIVE" }),
    ]);
    vi.mocked(assignClientManager).mockResolvedValue({ id: "c7", name: "Libre", manager: { id: "g1", username: "ana@and.ec" } });
    const { onChanged } = await open();
    const toggle = screen.getByRole("button", { name: "vincular cliente" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(getAdminClients).not.toHaveBeenCalled();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(await screen.findByRole("button", { name: "Libre" }));
    expect(screen.queryByRole("button", { name: "Con gestor" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Inactivo" })).not.toBeInTheDocument();
    expect(assignClientManager).toHaveBeenCalledWith("c7", "g1");
    expect(await screen.findByRole("status")).toHaveTextContent("Libre quedó asignado.");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(onChanged).toHaveBeenCalledOnce();
  });

  it("sin clientes libres lo dice; si la bandeja falla, también", async () => {
    vi.mocked(getAdminClients).mockRejectedValue(new Error("caído"));
    await open();
    await userEvent.click(screen.getByRole("button", { name: "vincular cliente" }));
    expect(screen.getByText("No hay clientes sin gestor ahora mismo.")).toBeInTheDocument();
  });

  it("un gestor dado de baja no ofrece vincular", async () => {
    await open(teamMemberDetail({ status: "INACTIVE" }));
    expect(screen.queryByRole("button", { name: "vincular cliente" })).not.toBeInTheDocument();
  });

  it("desvincular deja al cliente sin gestor", async () => {
    vi.mocked(assignClientManager).mockResolvedValue({ id: "c1", name: "Migo Norte", manager: null });
    const { onChanged } = await open();
    await userEvent.click(screen.getByRole("button", { name: "Desvincular a Migo Norte" }));
    expect(assignClientManager).toHaveBeenCalledWith("c1", null);
    expect(await screen.findByRole("status")).toHaveTextContent("Migo Norte quedó sin gestor.");
    expect(onChanged).toHaveBeenCalledOnce();
  });

  it("escribir borra el aviso anterior", async () => {
    vi.mocked(assignClientManager).mockResolvedValue({ id: "c1", name: "Migo Norte", manager: null });
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Desvincular a Migo Norte" }));
    await screen.findByRole("status");
    await userEvent.type(field("Nombre"), "x");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Desvincular a Migo Norte" }));
    await screen.findByRole("status");
    await userEvent.type(field("Correo"), "x");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Desvincular a Migo Norte" }));
    await screen.findByRole("status");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Rol" }), "ADMIN");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
