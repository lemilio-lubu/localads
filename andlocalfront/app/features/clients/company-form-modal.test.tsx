import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminCompany, rucPersona, rucSociedad, teamMember } from "../../../test/fixtures-clientes";
import { getCreditTermOptions } from "../../lib/admin-clients-api";
import { CompanyRequestError, createAdminCompany, getAdminCompany, resetAdminCompanyPassword, updateAdminCompany, type AdminCompany, type AdminCompanyWithCredentials } from "../../lib/admin-companies-api";
import { getTeam } from "../../lib/team-api";
import CompanyFormModal from "./company-form-modal";

/* CompanyRequestError es la de verdad: el formulario decide por sus detalles
   (sucursal y campo) dónde pintar el error de la API. */
vi.mock("../../lib/admin-companies-api", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../lib/admin-companies-api")>(),
  createAdminCompany: vi.fn(), getAdminCompany: vi.fn(), resetAdminCompanyPassword: vi.fn(), updateAdminCompany: vi.fn(),
}));
vi.mock("../../lib/admin-clients-api", () => ({ getCreditTermOptions: vi.fn() }));
vi.mock("../../lib/team-api", () => ({ getTeam: vi.fn() }));

function setup(options: { companyId?: string | null; isAdmin?: boolean } = {}) {
  const onClose = vi.fn();
  const onCreated = vi.fn();
  const onSaved = vi.fn();
  const onPasswordReset = vi.fn();
  const view = render(<CompanyFormModal companyId={options.companyId ?? null} isAdmin={options.isAdmin} onClose={onClose} onCreated={onCreated} onSaved={onSaved} onPasswordReset={onPasswordReset} />);
  return { ...view, onClose, onCreated, onSaved, onPasswordReset };
}

const field = (name: string | RegExp) => screen.getByRole("textbox", { name });

async function fillCompany() {
  await userEvent.type(field("Nombre de la empresa"), "  Bogati ");
  await userEvent.type(field("Razón social"), "  Comercial Bogati S.A. ");
  await userEvent.type(field("Correo de acceso"), "dueno@bogati.ec");
}

async function fillBranch(name = "Bogati Norte", ruc = rucSociedad, email = "f@bogati.ec") {
  await userEvent.type(field("Nombre de la sucursal"), name);
  if (ruc) await userEvent.type(field("RUC"), ruc);
  if (email) await userEvent.type(field("Correo para facturas"), email);
}

const created = (): AdminCompanyWithCredentials => ({ ...adminCompany(), credentials: { username: "dueno@bogati.ec", temporaryPassword: "temporal" } });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getCreditTermOptions).mockResolvedValue({ days: [] } as never);
  vi.mocked(getTeam).mockResolvedValue([teamMember({ id: "g1", username: "ana@and.ec" })]);
});

describe("CompanyFormModal: alta de una empresa", () => {
  it("se presenta como empresa nueva con una primera sucursal abierta", () => {
    setup();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Nueva empresa" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sucursales · 1" })).toBeInTheDocument();
    expect(screen.getByText("Primera sucursal")).toBeInTheDocument();
    expect(field("Correo de acceso")).toHaveAccessibleDescription("Con este correo se entra a todas sus sucursales");
    expect(field("Razón social")).toHaveAccessibleDescription("A este nombre salen las facturas de todas sus sucursales");
    expect(screen.getByText("Se generará una contraseña temporal para el correo de acceso. La verás una sola vez.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Quitar/ })).not.toBeInTheDocument();
    expect(getAdminCompany).not.toHaveBeenCalled();
  });

  it("guardar vacío marca empresa, razón social, correo y sucursal, sin enviar nada", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    expect(field("Nombre de la empresa")).toHaveAccessibleDescription("Escribe el nombre de la empresa.");
    expect(field("Razón social")).toHaveAccessibleDescription("Escribe la razón social, como aparece en el RUC.");
    expect(field("Razón social")).toHaveAttribute("aria-invalid", "true");
    expect(field("Correo de acceso")).toHaveAccessibleDescription("Escribe el correo.");
    expect(field("Nombre de la sucursal")).toHaveAccessibleDescription("El nombre necesita al menos 2 caracteres.");
    expect(field("RUC")).toHaveAccessibleDescription("Escribe el RUC del cliente.");
    expect(field("Correo para facturas")).toHaveAccessibleDescription("Escribe un correo válido.");
    expect(createAdminCompany).not.toHaveBeenCalled();
    await waitFor(() => expect(field("Nombre de la empresa")).toHaveFocus());
  });

  it("una razón social de un solo carácter tampoco vale; el resto bien no basta para enviar", async () => {
    setup();
    await userEvent.type(field("Nombre de la empresa"), "Bogati");
    await userEvent.type(field("Razón social"), " B ");
    await userEvent.type(field("Correo de acceso"), "dueno@bogati");
    await fillBranch();
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    expect(field("Razón social")).toHaveAccessibleDescription("Escribe la razón social, como aparece en el RUC.");
    expect(field("Correo de acceso")).toHaveAccessibleDescription("El correo no es válido.");
    expect(field("Nombre de la empresa")).not.toHaveAttribute("aria-invalid", "true");
    expect(createAdminCompany).not.toHaveBeenCalled();
    await waitFor(() => expect(field("Razón social")).toHaveFocus());
  });

  it("crear envía empresa, razón social (legalName) y sucursales normalizadas, y cierra", async () => {
    const company = created();
    vi.mocked(createAdminCompany).mockResolvedValue(company);
    const { onCreated, onClose } = setup();
    await fillCompany();
    await fillBranch("  Bogati Norte ", "1790-011674 001");
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    expect(createAdminCompany).toHaveBeenCalledWith({
      name: "Bogati", legalName: "Comercial Bogati S.A.", accessEmail: "dueno@bogati.ec", managerId: undefined,
      branches: [{ name: "Bogati Norte", email: "f@bogati.ec", ruc: rucSociedad, address: "", phone: "", accountType: "PREPAGO", platforms: ["META"], creditDays: 0, creditLimit: 0 }],
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(onCreated).toHaveBeenCalledWith(company);
  });

  it("una sucursal pospago pide línea y días, y los envía", async () => {
    vi.mocked(createAdminCompany).mockResolvedValue(created());
    setup();
    await fillCompany();
    await fillBranch();
    await userEvent.click(screen.getByRole("radio", { name: /Pospago/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Google" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Meta" }));
    await userEvent.clear(screen.getByRole("spinbutton", { name: "Días de crédito" }));
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    expect(screen.getByRole("spinbutton", { name: "Línea de crédito" })).toHaveAccessibleDescription("Escribe una línea de crédito mayor que cero, con máximo dos decimales.");
    expect(screen.getByRole("spinbutton", { name: "Días de crédito" })).toHaveAccessibleDescription("Entre 1 y 365 días de crédito.");
    expect(createAdminCompany).not.toHaveBeenCalled();
    /* El foco salta al primer campo con error en el siguiente frame: se espera antes de escribir. */
    await waitFor(() => expect(screen.getByRole("spinbutton", { name: "Línea de crédito" })).toHaveFocus());
    await userEvent.type(screen.getByRole("spinbutton", { name: "Días de crédito" }), "45");
    await userEvent.type(screen.getByRole("spinbutton", { name: "Línea de crédito" }), "750");
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    expect(createAdminCompany).toHaveBeenCalledWith(expect.objectContaining({ branches: [expect.objectContaining({ accountType: "POSTPAGO", platforms: ["GOOGLE"], creditDays: 45, creditLimit: 750 })] }));
  });

  it("con plazos de Migo los días son una lista, y arrancan en 30 si existe", async () => {
    vi.mocked(getCreditTermOptions).mockResolvedValue({ days: [15, 30] } as never);
    vi.mocked(createAdminCompany).mockResolvedValue(created());
    setup();
    await userEvent.click(screen.getByRole("radio", { name: /Pospago/ }));
    const select = await screen.findByRole("combobox", { name: "Días de crédito" });
    expect(select).toHaveValue("30");
    await userEvent.selectOptions(select, "15");
    expect(select).toHaveValue("15");
  });

  it("sin 30 entre los plazos de Migo, la sucursal arranca en el primero", async () => {
    vi.mocked(getCreditTermOptions).mockResolvedValue({ days: [20, 60] } as never);
    setup();
    await userEvent.click(screen.getByRole("radio", { name: /Pospago/ }));
    expect(await screen.findByRole("combobox", { name: "Días de crédito" })).toHaveValue("20");
  });

  it("el admin elige el gestor de todas las sucursales; sin elegir va null", async () => {
    vi.mocked(createAdminCompany).mockResolvedValue(created());
    setup({ isAdmin: true });
    expect(getTeam).toHaveBeenCalledWith({ role: "GESTOR", status: "ACTIVE" });
    const select = screen.getByRole("combobox", { name: "Gestor responsable" });
    expect(select).toHaveAccessibleDescription("De todas las sucursales; luego puedes cambiarlo en cada una");
    await fillCompany();
    await fillBranch();
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    expect(createAdminCompany).toHaveBeenLastCalledWith(expect.objectContaining({ managerId: null }));
    await userEvent.selectOptions(select, await screen.findByRole("option", { name: "ana@and.ec" }));
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    expect(createAdminCompany).toHaveBeenLastCalledWith(expect.objectContaining({ managerId: "g1" }));
  });

  it("un gestor no ve el selector; si fallan plazos y equipo, el formulario sigue", async () => {
    vi.mocked(getCreditTermOptions).mockRejectedValue(new Error("caído"));
    vi.mocked(getTeam).mockRejectedValue(new Error("caído"));
    setup();
    expect(screen.queryByRole("combobox", { name: "Gestor responsable" })).not.toBeInTheDocument();
    expect(getTeam).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("radio", { name: /Pospago/ }));
    expect(screen.getByRole("spinbutton", { name: "Días de crédito" })).toHaveValue(30);
  });

  it("mientras guarda, el botón dice «Guardando…» y está deshabilitado", async () => {
    vi.mocked(createAdminCompany).mockReturnValue(new Promise(() => undefined));
    setup();
    await fillCompany();
    await fillBranch();
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    expect(screen.getByRole("button", { name: "Guardando…" })).toBeDisabled();
  });

  it("un error de la API sin sucursal se muestra en el formulario y se borra al escribir", async () => {
    vi.mocked(createAdminCompany).mockRejectedValue(new CompanyRequestError("Ese correo de acceso ya está en uso", null));
    const { onClose } = setup();
    await fillCompany();
    await fillBranch();
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ese correo de acceso ya está en uso");
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.type(field("Nombre de la empresa"), "x");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("un fallo que no es Error cae en el texto genérico", async () => {
    vi.mocked(createAdminCompany).mockRejectedValue("caído");
    setup();
    await fillCompany();
    await fillBranch();
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No fue posible guardar la empresa");
  });

  it("un CLIENT_RUC_EXISTS de la segunda sucursal se pinta en su RUC, la abre y lleva el foco allí", async () => {
    vi.mocked(createAdminCompany).mockRejectedValue(new CompanyRequestError("Ya existe un cliente con este RUC", { branch: 1, field: "ruc" }));
    setup();
    await fillCompany();
    await fillBranch();
    await userEvent.click(screen.getByRole("button", { name: "añadir otra sucursal" }));
    await userEvent.type(field("Nombre de la sucursal"), "Bogati Sur");
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    await waitFor(() => expect(field("RUC")).toHaveAccessibleDescription("Ya existe un cliente con este RUC"));
    expect(screen.getByText("Sucursal 2")).toBeInTheDocument();
    await waitFor(() => expect(field("RUC")).toHaveFocus());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    /* La otra sucursal no se marca: el choque es de esta. */
    expect(screen.getByText(`RUC ${rucSociedad} · prepago · Meta`)).toBeInTheDocument();
    await userEvent.clear(field("RUC"));
    await userEvent.type(field("RUC"), rucPersona);
    expect(field("RUC")).toHaveAccessibleDescription("RUC válido · persona natural");
  });

  it("un CLIENT_EMAIL_EXISTS se pinta en el correo de su sucursal; cambiar otro campo no lo borra", async () => {
    vi.mocked(createAdminCompany).mockRejectedValue(new CompanyRequestError("Ya existe un cliente con este correo", { branch: 0, field: "email" }));
    setup();
    await fillCompany();
    await fillBranch();
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    await waitFor(() => expect(field("Correo para facturas")).toHaveAccessibleDescription("Ya existe un cliente con este correo"));
    await userEvent.type(field("Nombre de la sucursal"), "x");
    expect(field("Correo para facturas")).toHaveAccessibleDescription("Ya existe un cliente con este correo");
  });

  it("un error con una sucursal que ya no existe, o con otro campo, va al aviso general", async () => {
    vi.mocked(createAdminCompany).mockRejectedValueOnce(new CompanyRequestError("Sucursal 5 inválida", { branch: 4, field: "ruc" }))
      .mockRejectedValueOnce(new CompanyRequestError("Nombre repetido", { branch: 0, field: "name" }));
    setup();
    await fillCompany();
    await fillBranch();
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sucursal 5 inválida");
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nombre repetido");
  });

  it("cancelar cierra sin guardar", async () => {
    const { onClose } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("CompanyFormModal: varias sucursales", () => {
  it("no se añade otra si la abierta está incompleta: enseña lo que le falta", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "añadir otra sucursal" }));
    expect(screen.getByRole("heading", { name: "Sucursales · 1" })).toBeInTheDocument();
    expect(field("Nombre de la sucursal")).toHaveAccessibleDescription("El nombre necesita al menos 2 caracteres.");
  });

  it("la nueva copia RUC, correo, cuenta y plataformas de la anterior, sin el nombre ni errores", async () => {
    setup();
    await userEvent.type(field("Nombre de la empresa"), "Bogati");
    await fillBranch();
    await userEvent.click(screen.getByRole("checkbox", { name: "TikTok" }));
    await userEvent.click(screen.getByRole("button", { name: "añadir otra sucursal" }));
    expect(screen.getByRole("heading", { name: "Sucursales · 2" })).toBeInTheDocument();
    expect(screen.getByText("Sucursal 2")).toBeInTheDocument();
    expect(screen.getByText("RUC, correo, cuenta y plataformas copiados de la anterior: cámbialos si hace falta")).toBeInTheDocument();
    expect(field("Nombre de la sucursal")).toHaveValue("");
    expect(field("Nombre de la sucursal")).toHaveAttribute("placeholder", "Ej. Bogati Sur");
    expect(field("Nombre de la sucursal")).not.toHaveAttribute("aria-invalid", "true");
    expect(field("RUC")).toHaveValue(rucSociedad);
    expect(field("Correo para facturas")).toHaveValue("f@bogati.ec");
    expect(screen.getByRole("checkbox", { name: "TikTok" })).toBeChecked();
    expect(screen.getByText("Bogati Norte")).toBeInTheDocument();
    expect(screen.getByText(`RUC ${rucSociedad} · prepago · Meta, TikTok`)).toBeInTheDocument();
  });

  it("la sucursal añadida no enseña errores hasta el siguiente envío, y entonces su resumen dice que le faltan datos", async () => {
    setup();
    await fillCompany();
    await fillBranch();
    await userEvent.click(screen.getByRole("button", { name: "añadir otra sucursal" }));
    await userEvent.click(screen.getByRole("button", { name: "Editar Bogati Norte" }));
    expect(screen.getByText("Sucursal 2")).toBeInTheDocument();
    expect(screen.getByText(`RUC ${rucSociedad} · prepago · Meta`)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    expect(createAdminCompany).not.toHaveBeenCalled();
    /* Se abre la que tiene el problema. */
    expect(field("Nombre de la sucursal")).toHaveAccessibleDescription("El nombre necesita al menos 2 caracteres.");
  });

  it("una sucursal cerrada con errores lo dice en su resumen", async () => {
    setup();
    await fillCompany();
    await fillBranch();
    await userEvent.click(screen.getByRole("button", { name: "añadir otra sucursal" }));
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    await userEvent.type(field("Nombre de la sucursal"), "Bogati Sur");
    await userEvent.clear(field("Correo para facturas"));
    await userEvent.click(screen.getByRole("button", { name: "Editar Bogati Norte" }));
    expect(screen.getByText("Le faltan datos")).toBeInTheDocument();
  });

  it("una sucursal sin nombre ni plataformas se resume como «Sucursal N» y «sin plataformas»; pospago dice «pospago»", async () => {
    setup();
    await fillBranch();
    await userEvent.click(screen.getByRole("radio", { name: /Pospago/ }));
    await userEvent.type(screen.getByRole("spinbutton", { name: "Línea de crédito" }), "100");
    await userEvent.click(screen.getByRole("checkbox", { name: "Meta" }));
    await userEvent.click(screen.getByRole("button", { name: "añadir otra sucursal" }));
    expect(screen.getByText(`RUC ${rucSociedad} · pospago · sin plataformas`)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Editar Bogati Norte" }));
    await userEvent.click(screen.getByRole("button", { name: "Quitar Bogati Norte" }));
    expect(screen.getByRole("heading", { name: "Sucursales · 1" })).toBeInTheDocument();
    expect(screen.getByText("Primera sucursal")).toBeInTheDocument();
  });

  it("quitar una sucursal resumida deja la abierta y renumera", async () => {
    vi.mocked(createAdminCompany).mockResolvedValue(created());
    setup();
    await fillCompany();
    await fillBranch();
    await userEvent.click(screen.getByRole("button", { name: "añadir otra sucursal" }));
    await userEvent.type(field("Nombre de la sucursal"), "Bogati Sur");
    await userEvent.click(screen.getByRole("button", { name: "añadir otra sucursal" }));
    await userEvent.type(field("Nombre de la sucursal"), "Bogati Centro");
    expect(screen.getByRole("heading", { name: "Sucursales · 3" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Quitar Bogati Norte" }));
    expect(screen.getByRole("heading", { name: "Sucursales · 2" })).toBeInTheDocument();
    expect(field("Nombre de la sucursal")).toHaveValue("Bogati Centro");
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    expect(vi.mocked(createAdminCompany).mock.calls[0][0].branches.map((branch) => branch.name)).toEqual(["Bogati Sur", "Bogati Centro"]);
  });

  it("al quitar una sucursal, el error de la API sigue a la suya y se borra si era la quitada", async () => {
    vi.mocked(createAdminCompany).mockRejectedValueOnce(new CompanyRequestError("Ya existe un cliente con este RUC", { branch: 2, field: "ruc" }))
      .mockRejectedValueOnce(new CompanyRequestError("Ya existe un cliente con este RUC", { branch: 1, field: "ruc" }));
    setup();
    await fillCompany();
    await fillBranch();
    for (const name of ["Bogati Sur", "Bogati Centro"]) {
      await userEvent.click(screen.getByRole("button", { name: "añadir otra sucursal" }));
      await userEvent.type(field("Nombre de la sucursal"), name);
    }
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    await waitFor(() => expect(field("RUC")).toHaveAccessibleDescription("Ya existe un cliente con este RUC"));
    /* Se quita la primera: Centro pasa a ser la 2 y conserva su error. */
    await userEvent.click(screen.getByRole("button", { name: "Quitar Bogati Norte" }));
    expect(field("Nombre de la sucursal")).toHaveValue("Bogati Centro");
    expect(field("RUC")).toHaveAccessibleDescription("Ya existe un cliente con este RUC");
    await userEvent.click(screen.getByRole("button", { name: "Crear empresa" }));
    await waitFor(() => expect(screen.getByText("Sucursal 2")).toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: "Quitar Bogati Centro" }));
    expect(field("RUC")).toHaveAccessibleDescription("RUC válido · sociedad");
  });

  it("hasta 20 sucursales a la vez: después ya no se ofrece añadir", async () => {
    setup();
    await fillBranch("Local 1");
    for (let index = 2; index <= 20; index++) {
      await userEvent.click(screen.getByRole("button", { name: "añadir otra sucursal" }));
      await userEvent.type(field("Nombre de la sucursal"), `Local ${index}`);
    }
    expect(screen.getByRole("heading", { name: "Sucursales · 20" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "añadir otra sucursal" })).not.toBeInTheDocument();
    expect(screen.getByText("Hasta 20 a la vez. Añade el resto después desde la empresa.")).toBeInTheDocument();
  }, 20_000);
});

describe("CompanyFormModal: editar una empresa", () => {
  it("carga la empresa y parte de su nombre, razón social y correo de acceso", async () => {
    vi.mocked(getAdminCompany).mockResolvedValue(adminCompany());
    setup({ companyId: "e1" });
    expect(getAdminCompany).toHaveBeenCalledWith("e1");
    expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
    expect(await screen.findByRole("heading", { name: "Bogati" })).toBeInTheDocument();
    expect(screen.getByText("Editar nombre, razón social y acceso")).toBeInTheDocument();
    expect(field("Razón social")).toHaveValue("Comercial Bogati S.A.");
    expect(field("Correo de acceso")).toHaveValue("dueno@bogati.ec");
    expect(field("Correo de acceso")).toHaveAccessibleDescription("Con este correo se entra a las 2 sucursales");
    expect(screen.queryByRole("heading", { name: /Sucursales/ })).not.toBeInTheDocument();
    expect(getCreditTermOptions).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeEnabled();
  });

  it("guardar envía solo lo que cambió, la razón social como legalName", async () => {
    const saved = adminCompany({ legalName: "Bogati Cía. Ltda." });
    vi.mocked(getAdminCompany).mockResolvedValue(adminCompany());
    vi.mocked(updateAdminCompany).mockResolvedValue(saved);
    const { onSaved, onClose } = setup({ companyId: "e1" });
    await screen.findByRole("heading", { name: "Bogati" });
    await userEvent.clear(field("Razón social"));
    await userEvent.type(field("Razón social"), " Bogati Cía. Ltda. ");
    await userEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(updateAdminCompany).toHaveBeenCalledWith("e1", { legalName: "Bogati Cía. Ltda." });
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(onSaved).toHaveBeenCalledWith(saved);
  });

  it("cambiar nombre y correo los envía y avisa de que se cerrarán las sesiones", async () => {
    vi.mocked(getAdminCompany).mockResolvedValue(adminCompany());
    vi.mocked(updateAdminCompany).mockResolvedValue(adminCompany());
    setup({ companyId: "e1" });
    await screen.findByRole("heading", { name: "Bogati" });
    await userEvent.clear(field("Nombre de la empresa"));
    await userEvent.type(field("Nombre de la empresa"), "Bogati Group");
    await userEvent.clear(field("Correo de acceso"));
    await userEvent.type(field("Correo de acceso"), "Nuevo@Bogati.ec");
    expect(field("Correo de acceso")).toHaveAccessibleDescription("Se cerrarán las sesiones abiertas: entrará con el correo nuevo y su misma contraseña");
    await userEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(updateAdminCompany).toHaveBeenCalledWith("e1", { name: "Bogati Group", accessEmail: "Nuevo@Bogati.ec" });
  });

  it("sin cambios no llama a la API y devuelve la empresa tal cual", async () => {
    const company = adminCompany();
    vi.mocked(getAdminCompany).mockResolvedValue(company);
    const { onSaved, onClose } = setup({ companyId: "e1" });
    await screen.findByRole("heading", { name: "Bogati" });
    await userEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(updateAdminCompany).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledWith(company);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("al editar, la razón social vacía tampoco se envía; los errores de API van al aviso general", async () => {
    vi.mocked(getAdminCompany).mockResolvedValue(adminCompany());
    vi.mocked(updateAdminCompany).mockRejectedValue(new CompanyRequestError("Ya existe un cliente con este correo", { branch: 0, field: "email" }));
    setup({ companyId: "e1" });
    await screen.findByRole("heading", { name: "Bogati" });
    await userEvent.clear(field("Razón social"));
    await userEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(field("Razón social")).toHaveAccessibleDescription("Escribe la razón social, como aparece en el RUC.");
    expect(updateAdminCompany).not.toHaveBeenCalled();
    await userEvent.type(field("Razón social"), "Otra S.A.");
    await userEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ya existe un cliente con este correo");
  });

  it("si no se puede cargar, lo dice y no pinta el formulario", async () => {
    vi.mocked(getAdminCompany).mockRejectedValueOnce(new Error("Empresa no encontrada"));
    setup({ companyId: "e1" });
    expect(await screen.findByRole("alert")).toHaveTextContent("Empresa no encontrada");
    expect(screen.queryByRole("textbox", { name: "Razón social" })).not.toBeInTheDocument();
  });

  it("un fallo de carga sin mensaje cae en el genérico", async () => {
    vi.mocked(getAdminCompany).mockRejectedValueOnce("x");
    setup({ companyId: "e1" });
    expect(await screen.findByRole("alert")).toHaveTextContent("No fue posible consultar la empresa");
  });

  it("con sucursales de otra cartera queda de solo lectura, sin guardar ni restablecer", async () => {
    vi.mocked(getAdminCompany).mockResolvedValue(adminCompany({ manageable: false }));
    setup({ companyId: "e1" });
    expect(await screen.findByRole("note")).toHaveTextContent("Tiene sucursales de otra cartera: solo un admin puede cambiar su nombre, su correo de acceso o su contraseña.");
    expect(field("Razón social")).toHaveAttribute("readonly");
    expect(field("Nombre de la empresa")).toHaveAttribute("readonly");
    expect(field("Correo de acceso")).toHaveAttribute("readonly");
    expect(screen.queryByRole("button", { name: "Guardar cambios" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Restablecer contraseña" })).not.toBeInTheDocument();
  });

  it("una empresa sin acceso ni sucursales parte del correo vacío", async () => {
    vi.mocked(getAdminCompany).mockResolvedValue(adminCompany({ accessUsername: null, branches: [] }));
    setup({ companyId: "e1" });
    await screen.findByRole("heading", { name: "Bogati" });
    expect(field("Correo de acceso")).toHaveValue("");
  });
});

describe("CompanyFormModal: restablecer la contraseña de la empresa", () => {
  async function openReset(company: AdminCompany = adminCompany()) {
    vi.mocked(getAdminCompany).mockResolvedValue(company);
    const view = setup({ companyId: "e1" });
    await userEvent.click(await screen.findByRole("button", { name: "Restablecer contraseña" }));
    return view;
  }

  it("avisa de las sesiones de todas sus sucursales y restablece al confirmar", async () => {
    const reset = created();
    vi.mocked(resetAdminCompanyPassword).mockResolvedValue(reset);
    const { onPasswordReset } = await openReset();
    expect(screen.getByText(/se cerrarán sus sesiones en las 2 sucursales/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Sí, restablecer" }));
    expect(resetAdminCompanyPassword).toHaveBeenCalledWith("e1");
    await waitFor(() => expect(onPasswordReset).toHaveBeenCalledWith(reset));
  });

  it("con una sola sucursal dice «su sucursal»; cancelar vuelve atrás", async () => {
    await openReset(adminCompany({ branches: [adminCompany().branches[0]] }));
    expect(screen.getByText(/se cerrarán sus sesiones en su sucursal/)).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole("region", { name: "Acceso al portal" })).getByRole("button", { name: "Cancelar" }));
    expect(screen.getByRole("button", { name: "Restablecer contraseña" })).toBeInTheDocument();
  });

  it("mientras restablece se bloquea; si falla, el error queda junto al botón", async () => {
    let fail!: (reason: unknown) => void;
    vi.mocked(resetAdminCompanyPassword).mockReturnValueOnce(new Promise((_, reject) => { fail = reject; })).mockRejectedValueOnce("x");
    await openReset();
    await userEvent.click(screen.getByRole("button", { name: "Sí, restablecer" }));
    expect(screen.getByRole("button", { name: "Restableciendo…" })).toBeDisabled();
    fail(new Error("Sin permiso"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sin permiso");
    await userEvent.click(screen.getByRole("button", { name: "Sí, restablecer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No fue posible restablecer la contraseña");
  });
});
