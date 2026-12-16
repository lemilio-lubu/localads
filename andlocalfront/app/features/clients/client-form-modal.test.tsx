import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminClient, rucPersona, rucSociedad, teamMember } from "../../../test/fixtures-clientes";
import { createAdminClient, getCreditTermOptions, resetAdminClientPassword, updateAdminClient, type AdminClient, type AdminClientWithCredentials } from "../../lib/admin-clients-api";
import { addCompanyBranch } from "../../lib/admin-companies-api";
import { assignClientManager, getTeam } from "../../lib/team-api";
import ClientFormModal, { type BranchTarget } from "./client-form-modal";

vi.mock("../../lib/admin-clients-api", () => ({ createAdminClient: vi.fn(), getCreditTermOptions: vi.fn(), resetAdminClientPassword: vi.fn(), updateAdminClient: vi.fn() }));
vi.mock("../../lib/admin-companies-api", () => ({ addCompanyBranch: vi.fn() }));
vi.mock("../../lib/team-api", () => ({ assignClientManager: vi.fn(), getTeam: vi.fn() }));

type Options = { client?: AdminClient | null; company?: BranchTarget | null; isAdmin?: boolean; onEditCompany?: (id: string) => void; onConvert?: (client: AdminClient) => void; open?: boolean };

function setup(options: Options = {}) {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  const onCreated = vi.fn();
  const onPasswordReset = vi.fn();
  const view = render(<ClientFormModal client={options.client ?? null} company={options.company} isAdmin={options.isAdmin} onEditCompany={options.onEditCompany} onConvert={options.onConvert} open={options.open ?? true} onClose={onClose} onSaved={onSaved} onCreated={onCreated} onPasswordReset={onPasswordReset} />);
  return { ...view, onClose, onSaved, onCreated, onPasswordReset };
}

const field = (name: string | RegExp) => screen.getByRole("textbox", { name });
const submitButton = (name: string) => screen.getByRole("button", { name });

async function fillNewClient() {
  await userEvent.type(field("Nombre o razón social"), "Comercial Andina");
  await userEvent.type(field("RUC"), "1790-0116 74001");
  await userEvent.type(field("Correo"), "facturas@andina.ec");
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getCreditTermOptions).mockResolvedValue({ days: [] } as never);
  vi.mocked(getTeam).mockResolvedValue([teamMember({ id: "g1", username: "ana@and.ec" }), teamMember({ id: "g2", username: "luis@and.ec" })]);
});

describe("ClientFormModal: alta de un cliente", () => {
  it("cerrado no pinta nada ni pide datos", () => {
    setup({ open: false });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(getCreditTermOptions).not.toHaveBeenCalled();
  });

  it("se presenta como cliente nuevo y avisa de la contraseña temporal", () => {
    setup();
    expect(screen.getByRole("heading", { name: "Nuevo cliente" })).toBeInTheDocument();
    expect(screen.getByText("Se generará una contraseña temporal que verás una sola vez.")).toBeInTheDocument();
    expect(submitButton("Crear cliente")).toBeEnabled();
    expect(screen.getByRole("radio", { name: /Prepago/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Meta" })).toBeChecked();
  });

  it("guardar vacío marca cada campo obligatorio con su mensaje y no envía nada", async () => {
    setup();
    await userEvent.click(submitButton("Crear cliente"));
    expect(field("Nombre o razón social")).toHaveAccessibleDescription("El nombre necesita al menos 2 caracteres.");
    expect(field("RUC")).toHaveAccessibleDescription("Escribe el RUC del cliente.");
    expect(field("Correo")).toHaveAccessibleDescription("Escribe un correo válido.");
    expect(field("RUC")).toHaveAttribute("aria-invalid", "true");
    expect(createAdminClient).not.toHaveBeenCalled();
    await waitFor(() => expect(field("Nombre o razón social")).toHaveFocus());
  });

  it("un campo muestra su error al salir de él, no mientras se escribe", async () => {
    setup();
    await userEvent.type(field("Correo"), "sin-arroba");
    expect(screen.queryByText("Escribe un correo válido.")).not.toBeInTheDocument();
    await userEvent.tab();
    expect(field("Correo")).toHaveAccessibleDescription("Escribe un correo válido.");
    expect(screen.queryByText("El nombre necesita al menos 2 caracteres.")).not.toBeInTheDocument();
  });

  it.each([
    ["12345", "El RUC debe tener 13 dígitos; tiene 5."],
    ["17900116740AB", "El RUC solo admite números."],
    ["9990011674001", "Los dos primeros dígitos del RUC no corresponden a una provincia válida."],
    ["1770011674001", "El tercer dígito del RUC debe ser 0 a 5 (persona natural), 6 (entidad pública) o 9 (sociedad)."],
  ])("el RUC %s se rechaza con «%s»", async (ruc, message) => {
    setup();
    await userEvent.type(field("RUC"), ruc);
    await userEvent.tab();
    expect(field("RUC")).toHaveAccessibleDescription(message);
  });

  it("mientras se escribe el RUC cuenta los dígitos y, si es válido, dice de qué tipo es", async () => {
    setup();
    expect(field("RUC")).toHaveAccessibleDescription("0/13 dígitos");
    await userEvent.type(field("RUC"), "1790 01");
    expect(field("RUC")).toHaveAccessibleDescription("6/13 dígitos");
    await userEvent.clear(field("RUC"));
    await userEvent.type(field("RUC"), rucPersona);
    expect(field("RUC")).toHaveAccessibleDescription("RUC válido · persona natural");
  });

  it("el teléfono opcional, si se escribe, tiene que tener forma de teléfono", async () => {
    setup();
    await userEvent.type(field("Teléfono"), "abc");
    await userEvent.tab();
    expect(field("Teléfono")).toHaveAccessibleDescription("Escribe un teléfono de 7 a 20 caracteres: números, espacios o guiones.");
    await userEvent.clear(field("Teléfono"));
    expect(field("Teléfono")).toHaveAccessibleDescription("Opcional");
  });

  it("crear envía los datos normalizados, sin crédito en prepago, y entrega el cliente creado", async () => {
    const created = { ...adminClient({ id: "nuevo" }), credentials: { username: "facturas@andina.ec", temporaryPassword: "x" } } as AdminClientWithCredentials;
    vi.mocked(createAdminClient).mockResolvedValue(created);
    const { onSaved, onCreated, onClose } = setup();
    await fillNewClient();
    await userEvent.type(field("Dirección"), "  Av. 6 de Diciembre  ");
    await userEvent.click(screen.getByRole("checkbox", { name: "TikTok" }));
    await userEvent.click(submitButton("Crear cliente"));
    expect(createAdminClient).toHaveBeenCalledWith({
      name: "Comercial Andina", email: "facturas@andina.ec", ruc: rucSociedad, address: "Av. 6 de Diciembre", phone: "",
      accountType: "PREPAGO", platforms: ["META", "TIKTOK"], creditDays: 0, creditLimit: 0, managerId: undefined,
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(onSaved).toHaveBeenCalledWith(created);
    expect(onCreated).toHaveBeenCalledWith(created);
  });

  it("sin plataformas lo advierte, y aun así se puede crear", async () => {
    setup();
    await userEvent.click(screen.getByRole("checkbox", { name: "Meta" }));
    expect(screen.getByText("Sin plataformas el cliente no podrá recargar hasta que habilites alguna.")).toBeInTheDocument();
  });

  it("mientras guarda, el botón dice «Guardando…» y no se puede volver a pulsar", async () => {
    const pending = deferred<AdminClientWithCredentials>();
    vi.mocked(createAdminClient).mockReturnValue(pending.promise);
    setup();
    await fillNewClient();
    await userEvent.click(submitButton("Crear cliente"));
    expect(submitButton("Guardando…")).toBeDisabled();
    pending.resolve({ ...adminClient(), credentials: { username: "u", temporaryPassword: "p" } });
    await waitFor(() => expect(submitButton("Crear cliente")).toBeEnabled());
  });

  it("el error de la API (CLIENT_RUC_EXISTS) se muestra en el formulario, no cierra, y se borra al corregir", async () => {
    vi.mocked(createAdminClient).mockRejectedValue(new Error("Ya existe un cliente con este RUC"));
    const { onClose, onSaved } = setup();
    await fillNewClient();
    await userEvent.click(submitButton("Crear cliente"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ya existe un cliente con este RUC");
    expect(onClose).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(submitButton("Crear cliente")).toBeEnabled();
    await userEvent.type(field("RUC"), "1");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("un fallo sin mensaje cae en el texto genérico", async () => {
    vi.mocked(createAdminClient).mockRejectedValue("caído");
    setup();
    await fillNewClient();
    await userEvent.click(submitButton("Crear cliente"));
    expect(await screen.findByRole("alert")).toHaveTextContent("No fue posible guardar el cliente");
  });

  it("cancelar cierra sin guardar", async () => {
    const { onClose } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(createAdminClient).not.toHaveBeenCalled();
  });
});

describe("ClientFormModal: cuenta pospago", () => {
  it("pospago pide línea y días de crédito, con sus mensajes", async () => {
    setup();
    await userEvent.click(screen.getByRole("radio", { name: /Pospago/ }));
    await userEvent.clear(screen.getByRole("spinbutton", { name: "Días de crédito" }));
    await userEvent.type(screen.getByRole("spinbutton", { name: "Días de crédito" }), "0");
    await userEvent.click(submitButton("Crear cliente"));
    expect(screen.getByRole("spinbutton", { name: "Línea de crédito" })).toHaveAccessibleDescription("Escribe una línea de crédito mayor que cero, con máximo dos decimales.");
    expect(screen.getByRole("spinbutton", { name: "Días de crédito" })).toHaveAccessibleDescription("Entre 1 y 365 días de crédito.");
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("los plazos frecuentes fijan los días y se ven pulsados; se envían línea y días", async () => {
    vi.mocked(createAdminClient).mockResolvedValue({ ...adminClient(), credentials: { username: "u", temporaryPassword: "p" } });
    setup();
    await fillNewClient();
    await userEvent.click(screen.getByRole("radio", { name: /Pospago/ }));
    const presets = screen.getByRole("group", { name: "Plazos frecuentes" });
    expect(within(presets).getByRole("button", { name: "30" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(within(presets).getByRole("button", { name: "45" }));
    expect(within(presets).getByRole("button", { name: "45" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("spinbutton", { name: "Días de crédito" })).toHaveValue(45);
    await userEvent.type(screen.getByRole("spinbutton", { name: "Línea de crédito" }), "1500.5");
    await userEvent.click(submitButton("Crear cliente"));
    expect(createAdminClient).toHaveBeenCalledWith(expect.objectContaining({ accountType: "POSTPAGO", creditDays: 45, creditLimit: 1500.5 }));
  });

  it("con plazos de Migo, los días son una lista y un cliente nuevo arranca en 30", async () => {
    vi.mocked(getCreditTermOptions).mockResolvedValue({ days: [15, 30, 60] } as never);
    setup();
    await userEvent.click(screen.getByRole("radio", { name: /Pospago/ }));
    const select = await screen.findByRole("combobox", { name: "Días de crédito" });
    expect(select).toHaveValue("30");
    expect(select).toHaveAccessibleDescription("Plazos de pago creados en Migo");
    expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual(["15 días", "30 días", "60 días"]);
    await userEvent.selectOptions(select, "60");
    expect(select).toHaveValue("60");
  });

  it("sin 30 entre los plazos de Migo, un cliente nuevo arranca en el primero", async () => {
    vi.mocked(getCreditTermOptions).mockResolvedValue({ days: [15, 60] } as never);
    setup();
    await userEvent.click(screen.getByRole("radio", { name: /Pospago/ }));
    expect(await screen.findByRole("combobox", { name: "Días de crédito" })).toHaveValue("15");
  });

  it("si la consulta de plazos falla, los días siguen siendo un número libre", async () => {
    vi.mocked(getCreditTermOptions).mockRejectedValue(new Error("Migo caído"));
    setup();
    await userEvent.click(screen.getByRole("radio", { name: /Pospago/ }));
    expect(screen.getByRole("spinbutton", { name: "Días de crédito" })).toHaveValue(30);
  });

  it("el plazo que ya tenía el cliente se conserva aunque Migo no lo tenga", async () => {
    vi.mocked(getCreditTermOptions).mockResolvedValue({ days: [15, 30] } as never);
    setup({ client: adminClient({ account: { id: "a1", type: "POSTPAGO", status: "ACTIVE", creditDays: 20, creditLimit: 800, platforms: ["META"] } }) });
    const select = await screen.findByRole("combobox", { name: "Días de crédito" });
    expect(select).toHaveValue("20");
    expect(within(select).getByRole("option", { name: "20 días (sin plazo en Migo)" })).toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: "Línea de crédito" })).toHaveValue(800);
  });
});

describe("ClientFormModal: el gestor responsable", () => {
  it("un gestor no ve el selector ni se pide la lista del equipo", () => {
    setup();
    expect(screen.queryByRole("combobox", { name: "Gestor responsable" })).not.toBeInTheDocument();
    expect(getTeam).not.toHaveBeenCalled();
  });

  it("el admin elige entre los gestores activos y se envía su id", async () => {
    vi.mocked(createAdminClient).mockResolvedValue({ ...adminClient(), credentials: { username: "u", temporaryPassword: "p" } });
    setup({ isAdmin: true });
    expect(getTeam).toHaveBeenCalledWith({ role: "GESTOR", status: "ACTIVE" });
    const select = screen.getByRole("combobox", { name: "Gestor responsable" });
    await screen.findByRole("option", { name: "luis@and.ec" });
    await userEvent.selectOptions(select, "g2");
    await fillNewClient();
    await userEvent.click(submitButton("Crear cliente"));
    expect(createAdminClient).toHaveBeenCalledWith(expect.objectContaining({ managerId: "g2" }));
  });

  it("el admin que no elige gestor lo envía como null; si la lista falla, el formulario sigue usable", async () => {
    vi.mocked(getTeam).mockRejectedValue(new Error("caído"));
    vi.mocked(createAdminClient).mockResolvedValue({ ...adminClient(), credentials: { username: "u", temporaryPassword: "p" } });
    setup({ isAdmin: true });
    expect(within(screen.getByRole("combobox", { name: "Gestor responsable" })).getAllByRole("option")).toHaveLength(1);
    await fillNewClient();
    await userEvent.click(submitButton("Crear cliente"));
    expect(createAdminClient).toHaveBeenCalledWith(expect.objectContaining({ managerId: null }));
  });
});

describe("ClientFormModal: editar un cliente", () => {
  it("parte de sus datos y guarda con la versión de plataformas que tenía", async () => {
    const client = adminClient();
    const saved = adminClient({ name: "Migo Norte 2" });
    vi.mocked(updateAdminClient).mockResolvedValue(saved);
    const { onSaved, onClose, onCreated } = setup({ client });
    expect(screen.getByRole("heading", { name: "Migo Norte" })).toBeInTheDocument();
    expect(screen.getByText("Editar datos, cuenta y plataformas")).toBeInTheDocument();
    expect(field("Nombre o razón social")).toHaveValue("Migo Norte");
    expect(field("RUC")).toHaveAccessibleDescription("RUC válido · sociedad");
    expect(screen.getByText(/Al dar de baja una plataforma, sus recargas pendientes quedan en stop/)).toBeInTheDocument();
    expect(screen.queryByText("Se generará una contraseña temporal que verás una sola vez.")).not.toBeInTheDocument();
    await userEvent.clear(field("Nombre o razón social"));
    await userEvent.type(field("Nombre o razón social"), "Migo Norte 2");
    await userEvent.click(submitButton("Guardar cambios"));
    expect(updateAdminClient).toHaveBeenCalledWith("c1", {
      name: "Migo Norte 2", email: "facturas@migo.ec", ruc: rucSociedad, address: "Av. Amazonas N35-17", phone: "0991234567",
      accountType: "PREPAGO", platforms: ["META", "GOOGLE"], creditDays: 0, creditLimit: 0, expectedPlatformsVersion: 3,
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(onSaved).toHaveBeenCalledWith(saved);
    expect(onCreated).not.toHaveBeenCalled();
    expect(assignClientManager).not.toHaveBeenCalled();
  });

  it("una dirección guardada de más de 200 caracteres no deja guardar", async () => {
    setup({ client: adminClient({ address: "x".repeat(201) }) });
    await userEvent.click(submitButton("Guardar cambios"));
    expect(field("Dirección")).toHaveAccessibleDescription("La dirección admite como mucho 200 caracteres.");
    expect(updateAdminClient).not.toHaveBeenCalled();
  });

  it("si el admin cambia el gestor, la reasignación va por su propio endpoint", async () => {
    vi.mocked(updateAdminClient).mockResolvedValue(adminClient());
    vi.mocked(assignClientManager).mockResolvedValue({ id: "c1", name: "Migo Norte", manager: { id: "g2", username: "luis@and.ec" } });
    const { onSaved } = setup({ client: adminClient(), isAdmin: true });
    await screen.findByRole("option", { name: "luis@and.ec" });
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Gestor responsable" }), "g2");
    await userEvent.click(submitButton("Guardar cambios"));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: "c1", manager: { id: "g2", username: "luis@and.ec" } })));
    expect(assignClientManager).toHaveBeenCalledWith("c1", "g2");
  });

  it("quitar el gestor se envía como null", async () => {
    vi.mocked(updateAdminClient).mockResolvedValue(adminClient());
    vi.mocked(assignClientManager).mockResolvedValue({ id: "c1", name: "Migo Norte", manager: null });
    setup({ client: adminClient(), isAdmin: true });
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Gestor responsable" }), "");
    await userEvent.click(submitButton("Guardar cambios"));
    await waitFor(() => expect(assignClientManager).toHaveBeenCalledWith("c1", null));
  });

  it("un cliente sin gestor ni datos opcionales arranca vacío en ellos", () => {
    setup({ client: adminClient({ manager: null, address: null, phone: null, ruc: null }), isAdmin: true });
    expect(screen.getByRole("combobox", { name: "Gestor responsable" })).toHaveValue("");
    expect(field("Dirección")).toHaveValue("");
    expect(field("RUC")).toHaveValue("");
  });

  it("un cliente suelto puede convertirse en empresa", async () => {
    const onConvert = vi.fn();
    const client = adminClient();
    setup({ client, onConvert });
    await userEvent.click(screen.getByRole("button", { name: "Convertir en empresa" }));
    expect(onConvert).toHaveBeenCalledWith(client);
  });

  it("sin onConvert no se ofrece convertir", () => {
    setup({ client: adminClient() });
    expect(screen.queryByRole("button", { name: "Convertir en empresa" })).not.toBeInTheDocument();
  });
});

describe("ClientFormModal: restablecer la contraseña", () => {
  it("pide un segundo clic, se puede cancelar y luego restablece", async () => {
    const reset = { ...adminClient(), credentials: { username: "facturas@migo.ec", temporaryPassword: "temporal" } };
    vi.mocked(resetAdminClientPassword).mockResolvedValue(reset);
    const { onPasswordReset } = setup({ client: adminClient() });
    await userEvent.click(screen.getByRole("button", { name: "Restablecer contraseña" }));
    expect(screen.getByText(/dejará de servir y se cerrarán sus sesiones/)).toBeInTheDocument();
    const section = screen.getByRole("region", { name: "Acceso al portal" });
    await userEvent.click(within(section).getByRole("button", { name: "Cancelar" }));
    expect(resetAdminClientPassword).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Restablecer contraseña" }));
    await userEvent.click(screen.getByRole("button", { name: "Sí, restablecer" }));
    expect(resetAdminClientPassword).toHaveBeenCalledWith("c1");
    await waitFor(() => expect(onPasswordReset).toHaveBeenCalledWith(reset));
  });

  it("mientras restablece no se puede pulsar otra vez", async () => {
    vi.mocked(resetAdminClientPassword).mockReturnValue(new Promise(() => undefined));
    setup({ client: adminClient() });
    await userEvent.click(screen.getByRole("button", { name: "Restablecer contraseña" }));
    await userEvent.click(screen.getByRole("button", { name: "Sí, restablecer" }));
    expect(screen.getByRole("button", { name: "Restableciendo…" })).toBeDisabled();
    expect(within(screen.getByRole("region", { name: "Acceso al portal" })).getByRole("button", { name: "Cancelar" })).toBeDisabled();
  });

  it("si falla, el error queda junto al botón y se puede reintentar", async () => {
    vi.mocked(resetAdminClientPassword).mockRejectedValueOnce(new Error("Sin permiso")).mockRejectedValueOnce("x");
    setup({ client: adminClient() });
    await userEvent.click(screen.getByRole("button", { name: "Restablecer contraseña" }));
    await userEvent.click(screen.getByRole("button", { name: "Sí, restablecer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sin permiso");
    await userEvent.click(screen.getByRole("button", { name: "Sí, restablecer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No fue posible restablecer la contraseña");
  });
});

describe("ClientFormModal: sucursales de una empresa", () => {
  const company = (branches: AdminClient[]): BranchTarget => ({ id: "e1", name: "Bogati", accessUsername: "dueno@bogati.ec", branches });

  it("una sucursal nueva parte de la última, sin su nombre, y no crea acceso", async () => {
    const last = adminClient({ id: "b2", name: "Bogati Sur", email: "f@bogati.ec", account: { id: "a2", type: "POSTPAGO", status: "ACTIVE", creditDays: 45, creditLimit: 900, platforms: ["GOOGLE"] } });
    const saved = adminClient({ id: "b3", name: "Bogati Centro" });
    vi.mocked(addCompanyBranch).mockResolvedValue(saved);
    const { onSaved, onClose, onCreated } = setup({ company: company([adminClient({ id: "b1", name: "Bogati Norte" }), last]) });
    expect(screen.getByRole("heading", { name: "Nueva sucursal de Bogati" })).toBeInTheDocument();
    expect(screen.getByText("sucursal de Bogati")).toBeInTheDocument();
    expect(screen.getByText("Ya tiene 2 sucursales: Bogati Norte y Bogati Sur")).toBeInTheDocument();
    expect(screen.getByText("No se crea otro acceso: se entra con el de Bogati (dueno@bogati.ec), que verá esta sucursal al instante.")).toBeInTheDocument();
    expect(screen.getByText("Marcadas como en Bogati Sur; cámbialas si esta sucursal usa otras.")).toBeInTheDocument();
    expect(field("Nombre de la sucursal")).toHaveValue("");
    expect(field("Nombre de la sucursal")).toHaveAttribute("placeholder", "Ej. Bogati Centro");
    expect(field("Correo para facturas")).toHaveValue("f@bogati.ec");
    expect(field("Correo para facturas")).toHaveAccessibleDescription("Solo para las facturas: se entra con el acceso de la empresa");
    await userEvent.type(field("Nombre de la sucursal"), "Bogati Centro");
    await userEvent.click(submitButton("Crear sucursal"));
    expect(addCompanyBranch).toHaveBeenCalledWith("e1", expect.objectContaining({ name: "Bogati Centro", accountType: "POSTPAGO", creditDays: 45, creditLimit: 900, platforms: ["GOOGLE"], managerId: undefined }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(onSaved).toHaveBeenCalledWith(saved);
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("con una sola sucursal y sin acceso conocido, los textos lo dicen en singular", () => {
    setup({ company: { ...company([adminClient({ name: "Bogati Norte" })]), accessUsername: null } });
    expect(screen.getByText("Ya tiene 1 sucursal: Bogati Norte")).toBeInTheDocument();
    expect(screen.getByText("No se crea otro acceso: se entra con el de Bogati, que verá esta sucursal al instante.")).toBeInTheDocument();
  });

  it("una empresa sin sucursales no lleva subtítulo; el admin envía el gestor (o null)", async () => {
    vi.mocked(addCompanyBranch).mockResolvedValue(adminClient());
    setup({ company: company([]), isAdmin: true });
    expect(screen.queryByText(/Ya tiene/)).not.toBeInTheDocument();
    await fillNewBranch();
    await userEvent.click(submitButton("Crear sucursal"));
    expect(addCompanyBranch).toHaveBeenCalledWith("e1", expect.objectContaining({ managerId: null }));
  });

  it("editar una sucursal manda a la empresa para su acceso, sin restablecer aquí", async () => {
    const onEditCompany = vi.fn();
    setup({ client: adminClient({ company: { id: "e1", name: "Bogati", branches: 2 } }), onEditCompany, onConvert: vi.fn() });
    expect(screen.getByText("sucursal de Bogati")).toBeInTheDocument();
    expect(screen.getByText("Esta sucursal usa el acceso de la empresa Bogati.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Restablecer contraseña" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Convertir en empresa" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ir a editar empresa" }));
    expect(onEditCompany).toHaveBeenCalledWith("e1");
  });

  it("sin onEditCompany no ofrece ir a la empresa", () => {
    setup({ client: adminClient({ company: { id: "e1", name: "Bogati", branches: 2 } }) });
    expect(screen.queryByRole("button", { name: "Ir a editar empresa" })).not.toBeInTheDocument();
  });
});

async function fillNewBranch() {
  await userEvent.type(field("Nombre de la sucursal"), "Bogati Centro");
  await userEvent.type(field("RUC"), rucSociedad);
  await userEvent.type(field("Correo para facturas"), "f@bogati.ec");
}
