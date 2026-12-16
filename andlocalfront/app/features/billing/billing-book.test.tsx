import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { authUser } from "../../../test/fixtures-clientes";
import { billingBook, duarte } from "../../../test/fixtures-facturacion";
import { AccountUserContext } from "../../lib/account-user";
import type { AuthUser } from "../../lib/auth-api";
import { addBillingProfile, archiveBillingProfile, getBillingBook, setDefaultBillingProfile, updateBillingProfile } from "../../lib/billing-profiles-api";
import { getMyBranches, type Branch } from "../../lib/recharges-api";
import BillingBook from "./billing-book";

vi.mock("../../lib/billing-profiles-api", async (original) => ({ ...(await original<typeof import("../../lib/billing-profiles-api")>()), getBillingBook: vi.fn(), addBillingProfile: vi.fn(), updateBillingProfile: vi.fn(), archiveBillingProfile: vi.fn(), setDefaultBillingProfile: vi.fn() }));
vi.mock("../../lib/recharges-api", () => ({ getMyBranches: vi.fn() }));

const branch = (clientId: string, name: string): Branch => ({ clientId, accountId: `a-${clientId}`, accountType: "POSTPAGO", name, company: "Bogati" });

function renderBook(user: AuthUser = authUser({ role: "CLIENT", clientId: "c1" })) {
  render(<AccountUserContext value={{ user, reload: vi.fn() }}><BillingBook /></AccountUserContext>);
}

const entry = (name: RegExp) => screen.getAllByRole("listitem").find((item) => name.test(item.textContent ?? ""))!;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getMyBranches).mockResolvedValue([branch("c1", "Bogati Norte"), branch("c2", "Bogati Sur"), branch("c3", "Bogati Centro")]);
  vi.mocked(getBillingBook).mockResolvedValue(billingBook());
});

describe("BillingBook: Mi cuenta › facturación", () => {
  it("carga la libreta de la empresa, dice que se comparte y que tus datos los cambia el gestor", async () => {
    renderBook();
    expect(screen.getByText("Cargando tus datos de facturación…")).toBeInTheDocument();
    expect(await screen.findByText("Compartidos por las 3 sucursales de Bogati. Los que usas siempre llegan elegidos en cada recarga.")).toBeInTheDocument();
    expect(getBillingBook).toHaveBeenCalledWith("c1");
    const own = entry(/Bogati S\.A\./);
    expect(own).toHaveTextContent("tus datos");
    expect(own).toHaveTextContent("siempre");
    expect(own).not.toHaveTextContent("Pídeselo a tu gestor");
    const eye = within(own).getByRole("button", { name: "ver los datos de Bogati S.A." });
    expect(eye).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(eye);
    expect(within(own).getByRole("button", { name: "ocultar los datos de Bogati S.A." })).toHaveAttribute("aria-expanded", "true");
    expect(own).toHaveTextContent("correofacturacion@bogati.ec");
    expect(own).toHaveTextContent("direcciónAv. 6 de Diciembre N34-120, Quito");
    expect(own).toHaveTextContent("teléfonosin registrar");
    expect(own).toHaveTextContent("¿Cambiaron? Pídeselo a tu gestor.");
    expect(within(own).queryByRole("button", { name: /editar|archivar|usar siempre/ })).not.toBeInTheDocument();
    await userEvent.click(within(own).getByRole("button", { name: "ocultar los datos de Bogati S.A." }));
    expect(own).not.toHaveTextContent("Av. 6 de Diciembre");
    const other = entry(/Inversiones Duarte/);
    expect(other).not.toHaveTextContent("otros datos");
    await userEvent.click(within(other).getByRole("button", { name: "ver los datos de Inversiones Duarte" }));
    expect(screen.getByRole("button", { name: "ver los datos de Bogati S.A." })).toBeInTheDocument();
    expect(other).toHaveTextContent(`correo${duarte.email}`);
    expect(within(other).getByRole("button", { name: "usar siempre Inversiones Duarte" })).toBeInTheDocument();
  });

  it("si alguna sucursal tiene otro correo, muestra a cuál llega la factura de cada una", async () => {
    vi.mocked(getBillingBook).mockResolvedValue(billingBook({ branchEmails: [{ branch: "Bogati Norte", email: "norte@bogati.ec" }, { branch: "Bogati Sur", email: "sur@bogati.ec" }] }));
    renderBook();
    await userEvent.click(await screen.findByRole("button", { name: "ver los datos de Bogati S.A." }));
    const own = entry(/Bogati S\.A\./);
    expect(within(own).getByText("Bogati Norte: norte@bogati.ec")).toBeInTheDocument();
    expect(within(own).getByText("Bogati Sur: sur@bogati.ec")).toBeInTheDocument();
  });

  it("solo con tus datos ofrece añadir; un cliente sin empresa no habla de sucursales", async () => {
    vi.mocked(getMyBranches).mockResolvedValue([{ ...branch("c9", "Tienda"), company: null }]);
    vi.mocked(getBillingBook).mockResolvedValue(billingBook({ profiles: [] }));
    renderBook();
    expect(await screen.findByText("Los que usas siempre llegan elegidos en cada recarga.")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "ver los datos de Bogati S.A." }));
    expect(entry(/Bogati S\.A\./)).toHaveTextContent("correofacturacion@bogati.ec");
    expect(screen.getByRole("button", { name: "añadir datos de facturación" })).toBeInTheDocument();
  });

  it("si falla la carga lo dice y reintenta", async () => {
    vi.mocked(getBillingBook).mockRejectedValueOnce(new Error("sin conexión")).mockResolvedValueOnce(billingBook());
    renderBook();
    expect(await screen.findByText("No pudimos cargar tus datos de facturación")).toBeInTheDocument();
    expect(screen.getByText("sin conexión")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "reintentar" }));
    expect(await screen.findByText("Inversiones Duarte")).toBeInTheDocument();
  });

  it("sin sucursal no hay libreta que mostrar", async () => {
    vi.mocked(getMyBranches).mockResolvedValue([]);
    renderBook();
    expect(await screen.findByText("Tu cuenta todavía no tiene una sucursal para facturar.")).toBeInTheDocument();
  });

  it("añadir guarda en la libreta y, si se pide, la deja para siempre", async () => {
    vi.mocked(addBillingProfile).mockResolvedValue({ ...duarte, id: "p2", name: "Andes Trading", ruc: "1792233445001", isDefault: true });
    renderBook();
    await userEvent.click(await screen.findByRole("button", { name: "añadir datos de facturación" }));
    expect(screen.getByRole("heading", { name: "Añadir datos de facturación" })).toHaveFocus();
    await userEvent.type(screen.getByLabelText("RUC"), "1792233445001");
    await userEvent.type(screen.getByLabelText("Nombre o razón social"), "Andes Trading");
    await userEvent.type(screen.getByLabelText("Correo"), "pagos@andes.ec");
    await userEvent.click(screen.getByRole("checkbox", { name: "usar siempre estos datos" }));
    await userEvent.click(screen.getByRole("button", { name: "guardar" }));
    expect(addBillingProfile).toHaveBeenCalledWith("c1", { ruc: "1792233445001", name: "Andes Trading", email: "pagos@andes.ec" }, true);
    expect(await screen.findByRole("status")).toHaveTextContent("Datos guardados en tu libreta.");
    expect(within(entry(/Andes Trading/)).getByText("siempre")).toBeInTheDocument();
    expect(within(entry(/Bogati S\.A\./)).queryByText("siempre")).not.toBeInTheDocument();
    expect(within(entry(/Bogati S\.A\./)).getByRole("button", { name: "usar siempre Bogati S.A." })).toBeInTheDocument();
  });

  it("editar cambia solo esa entrada; un error se queda en el formulario; cancelar vuelve", async () => {
    vi.mocked(updateBillingProfile).mockRejectedValueOnce(new Error("Ya tienes guardados estos datos")).mockResolvedValueOnce({ ...duarte, name: "Duarte Cía." });
    renderBook();
    await userEvent.click(await screen.findByRole("button", { name: "editar Inversiones Duarte" }));
    expect(screen.getByRole("heading", { name: "Editar Inversiones Duarte" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "añadir datos de facturación" })).toBeDisabled();
    expect(screen.getByLabelText("RUC")).toHaveValue("1791122334001");
    await userEvent.clear(screen.getByLabelText("Nombre o razón social"));
    await userEvent.type(screen.getByLabelText("Nombre o razón social"), "Duarte Cía.");
    await userEvent.click(screen.getByRole("button", { name: "guardar cambios" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ya tienes guardados estos datos");
    await userEvent.click(screen.getByRole("button", { name: "guardar cambios" }));
    expect(updateBillingProfile).toHaveBeenLastCalledWith("c1", "p1", { ruc: "1791122334001", name: "Duarte Cía.", email: "contabilidad@duarte.ec" });
    expect(await screen.findByText("Cambios guardados. Valen para las próximas recargas.")).toBeInTheDocument();
    expect(screen.getByText("Duarte Cía.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "editar Duarte Cía." })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "editar Duarte Cía." }));
    await userEvent.click(screen.getByRole("button", { name: "cancelar" }));
    expect(screen.queryByRole("heading", { name: /Editar/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "editar Duarte Cía." })).toHaveFocus();
  });

  it("archivar pide confirmarlo y, al hacerlo, la de siempre vuelve a tus datos", async () => {
    vi.mocked(getBillingBook).mockResolvedValue(billingBook({ defaultProfileId: "p1", profiles: [{ ...duarte, isDefault: true }] }));
    vi.mocked(archiveBillingProfile).mockResolvedValue(null);
    renderBook();
    await userEvent.click(await screen.findByRole("button", { name: "archivar Inversiones Duarte" }));
    const confirm = screen.getByRole("group", { name: "Archivar Inversiones Duarte" });
    expect(confirm).toHaveTextContent("¿Archivar estos datos? Las facturas ya pedidas no cambian.");
    expect(within(confirm).getByRole("button", { name: "cancelar" })).toHaveFocus();
    await userEvent.click(within(confirm).getByRole("button", { name: "cancelar" }));
    expect(archiveBillingProfile).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "archivar Inversiones Duarte" })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "archivar Inversiones Duarte" }));
    await userEvent.click(within(screen.getByRole("group")).getByRole("button", { name: "archivar" }));
    expect(archiveBillingProfile).toHaveBeenCalledWith("c1", "p1");
    expect(await screen.findByText("Archivaste Inversiones Duarte. Las facturas ya pedidas no cambian.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Datos de facturación" })).toHaveFocus();
    expect(screen.queryByText("Inversiones Duarte")).not.toBeInTheDocument();
    expect(within(entry(/Bogati S\.A\./)).getByText("siempre")).toBeInTheDocument();
  });

  it("tras archivar unos datos, los demás siguen pudiendo editarse y archivarse", async () => {
    const andes = { ...duarte, id: "p2", ruc: "1792233445001", name: "Andes Trading", email: "pagos@andes.ec", isDefault: true };
    vi.mocked(getBillingBook).mockResolvedValue(billingBook({ defaultProfileId: "p2", profiles: [duarte, andes] }));
    vi.mocked(archiveBillingProfile).mockResolvedValue(null);
    renderBook();
    await userEvent.click(await screen.findByRole("button", { name: "archivar Inversiones Duarte" }));
    await userEvent.click(within(screen.getByRole("group")).getByRole("button", { name: "archivar" }));
    await screen.findByText("Archivaste Inversiones Duarte. Las facturas ya pedidas no cambian.");
    expect(screen.getByRole("button", { name: "archivar Andes Trading" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "editar Andes Trading" })).toBeEnabled();
  });

  it("usar siempre cambia la predeterminada; si falla lo dice", async () => {
    vi.mocked(setDefaultBillingProfile).mockRejectedValueOnce(new Error("No pudimos cambiar los datos que usas siempre")).mockResolvedValueOnce(null);
    renderBook();
    await userEvent.click(await screen.findByRole("button", { name: "usar siempre Inversiones Duarte" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No pudimos cambiar los datos que usas siempre");
    expect(screen.getByRole("button", { name: "usar siempre Inversiones Duarte" })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "usar siempre Inversiones Duarte" }));
    expect(setDefaultBillingProfile).toHaveBeenLastCalledWith("c1", "p1");
    expect(await screen.findByText("Desde ahora cada recarga llega con Inversiones Duarte.")).toBeInTheDocument();
    expect(within(entry(/Inversiones Duarte/)).getByText("siempre")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Datos de facturación" })).toHaveFocus();
  });

  it("si archivar falla, el foco vuelve al botón de confirmar", async () => {
    vi.mocked(archiveBillingProfile).mockRejectedValue(new Error("No pudimos archivar los datos"));
    renderBook();
    await userEvent.click(await screen.findByRole("button", { name: "archivar Inversiones Duarte" }));
    await userEvent.click(within(screen.getByRole("group")).getByRole("button", { name: "archivar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No pudimos archivar los datos");
    expect(within(screen.getByRole("group")).getByRole("button", { name: "archivar" })).toHaveFocus();
  });

  it("con la libreta llena no ofrece añadir", async () => {
    vi.mocked(getBillingBook).mockResolvedValue(billingBook({ profiles: Array.from({ length: 20 }, (_, index) => ({ ...duarte, id: `p${index}`, name: `Datos ${index}` })) }));
    renderBook();
    expect(await screen.findByText("Tu libreta ya tiene 20 datos guardados. Archiva alguno para añadir otros.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "añadir datos de facturación" })).not.toBeInTheDocument();
  });

  it("el admin y el gestor no tienen libreta", () => {
    renderBook(authUser());
    expect(screen.getByText("Solo las cuentas de cliente tienen datos de facturación.")).toBeInTheDocument();
    expect(getMyBranches).not.toHaveBeenCalled();
  });
});
