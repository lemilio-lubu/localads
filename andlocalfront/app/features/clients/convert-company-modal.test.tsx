import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminClient, adminCompany } from "../../../test/fixtures-clientes";
import { convertToCompany, type AdminCompany } from "../../lib/admin-companies-api";
import ConvertCompanyModal from "./convert-company-modal";

vi.mock("../../lib/admin-companies-api", () => ({ convertToCompany: vi.fn() }));

function setup() {
  const onClose = vi.fn();
  const onConverted = vi.fn();
  render(<ConvertCompanyModal client={adminClient({ id: "c1", name: "Migo" })} onClose={onClose} onConverted={onConverted} />);
  return { onClose, onConverted };
}

const field = (name: string) => screen.getByRole("textbox", { name });
const convert = () => screen.getByRole("button", { name: "Convertir en empresa" });

beforeEach(() => vi.resetAllMocks());

describe("ConvertCompanyModal: pasar un cliente suelto a empresa", () => {
  it("parte del nombre del cliente en empresa, razón social y sucursal", () => {
    setup();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Convertir Migo en empresa" })).toBeInTheDocument();
    expect(field("Nombre de la empresa")).toHaveValue("Migo");
    expect(field("Razón social")).toHaveValue("Migo");
    expect(field("Razón social")).toHaveAccessibleDescription("A este nombre salen las facturas de todas sus sucursales");
    expect(field("Esta cuenta pasa a llamarse")).toHaveValue("Migo");
    expect(field("Esta cuenta pasa a llamarse")).toHaveAttribute("placeholder", "Ej. Migo Matriz");
    expect(screen.getByText("Sigue entrando con su correo y su contraseña de siempre.")).toBeInTheDocument();
  });

  it("los tres campos son obligatorios, cada uno con su mensaje, y no envía nada", async () => {
    setup();
    await userEvent.clear(field("Nombre de la empresa"));
    await userEvent.clear(field("Razón social"));
    await userEvent.type(field("Razón social"), " X ");
    await userEvent.clear(field("Esta cuenta pasa a llamarse"));
    expect(screen.queryByText("Escribe la razón social, como aparece en el RUC.")).not.toBeInTheDocument();
    await userEvent.click(convert());
    expect(field("Nombre de la empresa")).toHaveAccessibleDescription("Escribe el nombre de la empresa.");
    expect(field("Razón social")).toHaveAccessibleDescription("Escribe la razón social, como aparece en el RUC.");
    expect(field("Razón social")).toHaveAttribute("aria-invalid", "true");
    expect(field("Esta cuenta pasa a llamarse")).toHaveAccessibleDescription("Escribe el nombre de esta sucursal.");
    expect(convertToCompany).not.toHaveBeenCalled();
  });

  it("con todo por defecto envía la razón social como legalName y sin branchName (no cambió)", async () => {
    const company = adminCompany();
    vi.mocked(convertToCompany).mockResolvedValue(company);
    const { onConverted, onClose } = setup();
    await userEvent.click(convert());
    expect(convertToCompany).toHaveBeenCalledWith({ clientId: "c1", name: "Migo", legalName: "Migo" });
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(onConverted).toHaveBeenCalledWith(company);
  });

  it("los cambios se envían recortados, con el nombre nuevo de la sucursal", async () => {
    vi.mocked(convertToCompany).mockResolvedValue(adminCompany());
    setup();
    await userEvent.clear(field("Nombre de la empresa"));
    await userEvent.type(field("Nombre de la empresa"), " Migo Group ");
    await userEvent.clear(field("Razón social"));
    await userEvent.type(field("Razón social"), " Migo Comercial S.A. ");
    await userEvent.clear(field("Esta cuenta pasa a llamarse"));
    await userEvent.type(field("Esta cuenta pasa a llamarse"), " Migo Matriz ");
    await userEvent.click(convert());
    expect(convertToCompany).toHaveBeenCalledWith({ clientId: "c1", name: "Migo Group", legalName: "Migo Comercial S.A.", branchName: "Migo Matriz" });
  });

  it("mientras convierte, el botón dice «Convirtiendo…» y está deshabilitado", async () => {
    let finish!: (company: AdminCompany) => void;
    vi.mocked(convertToCompany).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    setup();
    await userEvent.click(convert());
    expect(screen.getByRole("button", { name: "Convirtiendo…" })).toBeDisabled();
    finish(adminCompany());
    await waitFor(() => expect(convert()).toBeEnabled());
  });

  it("el error de la API (CLIENT_ALREADY_IN_COMPANY) se muestra, no cierra, y se borra al escribir", async () => {
    vi.mocked(convertToCompany).mockRejectedValue(new Error("Este cliente ya es sucursal de una empresa"));
    const { onClose, onConverted } = setup();
    await userEvent.click(convert());
    expect(await screen.findByRole("alert")).toHaveTextContent("Este cliente ya es sucursal de una empresa");
    expect(onClose).not.toHaveBeenCalled();
    expect(onConverted).not.toHaveBeenCalled();
    for (const name of ["Nombre de la empresa", "Razón social", "Esta cuenta pasa a llamarse"]) {
      await userEvent.click(convert());
      await screen.findByRole("alert");
      await userEvent.type(field(name), "x");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    }
  });

  it("un fallo sin mensaje cae en el genérico", async () => {
    vi.mocked(convertToCompany).mockRejectedValue("x");
    setup();
    await userEvent.click(convert());
    expect(await screen.findByRole("alert")).toHaveTextContent("No fue posible convertir el cliente");
  });

  it("cancelar cierra sin convertir", async () => {
    const { onClose } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(convertToCompany).not.toHaveBeenCalled();
  });
});
