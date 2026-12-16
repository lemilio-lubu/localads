import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { billingBook, duarte } from "../../../test/fixtures-facturacion";
import { addBillingProfile, setDefaultBillingProfile } from "../../lib/billing-profiles-api";
import BillingProfilePicker from "./billing-profile-picker";

vi.mock("../../lib/billing-profiles-api", async (original) => ({ ...(await original<typeof import("../../lib/billing-profiles-api")>()), addBillingProfile: vi.fn(), setDefaultBillingProfile: vi.fn() }));

beforeEach(() => vi.resetAllMocks());

function renderPicker(props: Partial<Parameters<typeof BillingProfilePicker>[0]> = {}) {
  const onChoose = vi.fn();
  const onClose = vi.fn();
  render(<BillingProfilePicker open clientId="c1" book={billingBook()} selected="own" lead="Datos guardados de Bogati, compartidos por tus 3 sucursales." onClose={onClose} onChoose={onChoose} {...props} />);
  return { onChoose, onClose };
}

describe("BillingProfilePicker: ¿a quién facturamos?", () => {
  it("lista tus datos y los guardados, con la elegida marcada; elegir otra la devuelve sin tocar la libreta", async () => {
    const { onChoose } = renderPicker();
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "¿A quién facturamos?" })).toBeInTheDocument();
    expect(screen.getByText("Datos guardados de Bogati, compartidos por tus 3 sucursales.")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Bogati S\.A\./ })).toBeChecked();
    expect(screen.getByRole("button", { name: "usar tus datos" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: /Inversiones Duarte/ }));
    await userEvent.click(screen.getByRole("button", { name: "usar estos datos" }));
    expect(onChoose).toHaveBeenCalledWith("p1", billingBook());
    expect(setDefaultBillingProfile).not.toHaveBeenCalled();
  });

  it("«usar siempre estos datos» la marca como predeterminada antes de usarla", async () => {
    vi.mocked(setDefaultBillingProfile).mockResolvedValue(null);
    const { onChoose } = renderPicker();
    expect(screen.queryByRole("checkbox", { name: "usar siempre estos datos" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: /Inversiones Duarte/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: "usar siempre estos datos" }));
    await userEvent.click(screen.getByRole("button", { name: "usar estos datos" }));
    expect(setDefaultBillingProfile).toHaveBeenCalledWith("c1", "p1");
    expect(onChoose).toHaveBeenCalledWith("p1", expect.objectContaining({ defaultProfileId: "p1" }));
  });

  it("si no se puede marcar como predeterminada, lo dice y no cierra", async () => {
    vi.mocked(setDefaultBillingProfile).mockRejectedValue(new Error("Esos datos de facturación ya no están en tu libreta."));
    const { onChoose } = renderPicker();
    await userEvent.click(screen.getByRole("radio", { name: /Inversiones Duarte/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: "usar siempre estos datos" }));
    await userEvent.click(screen.getByRole("button", { name: "usar estos datos" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Esos datos de facturación ya no están en tu libreta.");
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("facturar con otros datos abre el formulario dentro y lo guardado queda elegido", async () => {
    const created = { ...duarte, id: "p2", ruc: "1792233445001", name: "Andes Trading" };
    vi.mocked(addBillingProfile).mockResolvedValue(created);
    const { onChoose } = renderPicker();
    await userEvent.click(screen.getByRole("button", { name: "facturar con otros datos" }));
    expect(screen.getByRole("heading", { name: "Facturar con otros datos" })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("RUC"), "1792233445001");
    await userEvent.type(screen.getByLabelText("Nombre o razón social"), "Andes Trading");
    await userEvent.type(screen.getByLabelText("Correo"), "contabilidad@duarte.ec");
    await userEvent.click(screen.getByRole("button", { name: "guardar y usar" }));
    expect(addBillingProfile).toHaveBeenCalledWith("c1", { ruc: "1792233445001", name: "Andes Trading", email: "contabilidad@duarte.ec" }, false);
    expect(onChoose).toHaveBeenCalledWith("p2", expect.objectContaining({ profiles: [duarte, created], defaultProfileId: null }));
  });

  it("volver a la lista no guarda nada", async () => {
    renderPicker();
    await userEvent.click(screen.getByRole("button", { name: "facturar con otros datos" }));
    expect(screen.getByRole("heading", { name: "Facturar con otros datos" })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "volver a la lista" }));
    expect(screen.getByRole("heading", { name: "¿A quién facturamos?" })).toHaveFocus();
    expect(addBillingProfile).not.toHaveBeenCalled();
  });

  it("guardar con «usar siempre» deja lo nuevo como predeterminado; un error se queda en el formulario", async () => {
    vi.mocked(addBillingProfile).mockRejectedValueOnce(new Error("Ya tienes guardados estos datos")).mockResolvedValueOnce({ ...duarte, id: "p2", isDefault: true });
    const { onChoose } = renderPicker();
    await userEvent.click(screen.getByRole("button", { name: "facturar con otros datos" }));
    await userEvent.type(screen.getByLabelText("RUC"), "1792233445001");
    await userEvent.type(screen.getByLabelText("Nombre o razón social"), "Andes Trading");
    await userEvent.type(screen.getByLabelText("Correo"), "pagos@andes.ec");
    await userEvent.click(screen.getByRole("checkbox", { name: "usar siempre estos datos" }));
    await userEvent.click(screen.getByRole("button", { name: "guardar y usar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ya tienes guardados estos datos");
    await userEvent.click(screen.getByRole("button", { name: "guardar y usar" }));
    expect(onChoose).toHaveBeenCalledWith("p2", expect.objectContaining({ defaultProfileId: "p2" }));
  });

  it("con la libreta llena no ofrece añadir; cancelar cierra", async () => {
    const profiles = Array.from({ length: 20 }, (_, index) => ({ ...duarte, id: `p${index}`, ruc: `17911223340${String(index).padStart(2, "0")}` }));
    const { onClose } = renderPicker({ book: billingBook({ profiles }) });
    expect(screen.queryByRole("button", { name: "facturar con otros datos" })).not.toBeInTheDocument();
    expect(screen.getByText(/Tu libreta ya tiene 20 datos guardados/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Mi cuenta, facturación" })).toHaveAttribute("href", "/cuenta/facturacion");
    await userEvent.click(screen.getByRole("button", { name: "cancelar" }));
    expect(onClose).toHaveBeenCalled();
  });
});
