import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bindablePauta, metaAccount, metaCatalog, metaStatus } from "../../../../test/fixtures-meta";
import * as api from "../../../lib/meta-ads-api";
import MetaDashboard from "./meta-dashboard";

vi.mock("../../../lib/meta-ads-api", async (original) => ({
  ...await original<typeof import("../../../lib/meta-ads-api")>(),
  getMetaStatus: vi.fn(), getMetaAccounts: vi.fn(), discoverMetaAccounts: vi.fn(), importMetaAccounts: vi.fn(), bindMetaAccounts: vi.fn(),
}));
const mocked = vi.mocked(api);

const one = metaAccount();
const two = metaAccount({ id: "m2", externalAccountId: "act_222222", name: "Cuenta Dos" });
const boundRow = metaAccount({ id: "m3", externalAccountId: "act_333333", name: "Cuenta Tres", assignment: "ANALYTICS_ONLY", binding: { id: "b", status: "ANALYTICS_ONLY", clientId: "c-9", clientName: "Panadería Sur", pautaId: "p-9", effectiveFrom: "2026-12-22T15:00:00.000Z" } });
const unreachable = metaAccount({ id: "m4", externalAccountId: "act_444444", name: null, currency: null, platformStatus: null, accessStatus: "NOT_ACCESSIBLE" });
const pautas = [bindablePauta("A"), bindablePauta("B", { companyName: "Grupo" })];

const row = (name: string) => within(screen.getByRole("article", { name }));
const picker = (name: string) => row(name).getByRole("combobox");
const pending = () => screen.queryByRole("region", { name: "Vínculos sin guardar" });
const batch = (results: Partial<api.BindingRow>[]): api.BindingBatch => ({ results: results.map((result, index) => ({ index, externalMetaAccountId: "", clientId: "", pautaId: "", outcome: "CREATED", warnings: [], ...result })), summary: { created: 0, unchanged: 0, conflicts: 0, errors: 0 } });

async function setup(accounts = [one, two, boundRow, unreachable], status = metaStatus()) {
  mocked.getMetaStatus.mockResolvedValue(status);
  mocked.getMetaAccounts.mockResolvedValue(metaCatalog(accounts, pautas));
  render(<MetaDashboard />);
  await waitFor(() => expect(screen.queryByText(/Comprobando/)).not.toBeInTheDocument());
}

beforeEach(() => vi.resetAllMocks());

describe("Meta Ads: conexión", () => {
  it.each([
    ["conectada", metaStatus(), "Lee como Local ADS."],
    ["simulada", metaStatus({ connector: "simulado" }), /no está conectado a Meta/],
    ["con error", metaStatus({ connection: { status: "ERROR", checkedAt: "2026-12-22T15:00:00.000Z", identity: null, error: { kind: "AUTH", providerCode: 190, message: "Meta rechazó la credencial" } } }), "Meta rechazó la credencial"],
  ])("%s: lo dice y deja descubrir", async (label, status, detail) => {
    await setup([one], status);
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.getByText(detail)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "descubrir cuentas" })).toBeEnabled();
  });

  it("apagada: explica por qué y no ofrece acciones que fallarían", async () => {
    await setup([], metaStatus({ connector: "desactivado", connection: { status: "DISABLED", checkedAt: "2026-12-22T15:00:00.000Z", identity: null, error: null } }));
    expect(screen.getByText(/META_READ_ENABLED/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "descubrir cuentas" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "importar ids" })).not.toBeInTheDocument();
  });

  it("si Meta tarda, el catálogo se ve igual", async () => {
    mocked.getMetaStatus.mockReturnValue(new Promise(() => {}));
    mocked.getMetaAccounts.mockResolvedValue(metaCatalog([one], pautas));
    render(<MetaDashboard />);
    expect(await screen.findByRole("article", { name: "Cuenta Uno" })).toBeInTheDocument();
    expect(screen.getByText(/Comprobando/)).toBeInTheDocument();
  });

  it("descubrir cuenta lo que encontró y recarga; si falla, dice el motivo", async () => {
    await setup();
    mocked.discoverMetaAccounts.mockResolvedValueOnce({ listed: 3, created: 1, updated: 2, noLongerAccessible: 1 });
    await userEvent.click(screen.getByRole("button", { name: "descubrir cuentas" }));
    expect(await screen.findByText("Meta lista 3 cuentas: 1 nueva y 1 que ya no se puede leer.")).toBeInTheDocument();
    expect(mocked.getMetaAccounts).toHaveBeenCalledTimes(2);
    mocked.discoverMetaAccounts.mockRejectedValueOnce(new Error("Meta no responde"));
    await userEvent.click(screen.getByRole("button", { name: "descubrir cuentas" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Meta no responde");
  });
});

describe("Meta Ads: catálogo", () => {
  it("pone primero lo pendiente y no inventa datos de una cuenta sin acceso", async () => {
    await setup();
    expect(screen.getAllByRole("article").map((item) => item.getAttribute("aria-label"))).toEqual(["Cuenta Dos", "Cuenta Uno", "act_444444", "Cuenta Tres"]);
    expect(row("act_444444").getAllByText("sin datos")).toHaveLength(2);
    expect(row("act_444444").getByText("Meta no deja leerla.")).toBeInTheDocument();
    expect(row("act_444444").queryByRole("combobox")).not.toBeInTheDocument();
    expect(row("Cuenta Tres").getByText("Panadería Sur")).toBeInTheDocument();
    expect(row("Cuenta Tres").getByText("solo analítica")).toBeInTheDocument();
  });

  it("filtra por situación y busca por cliente", async () => {
    await setup();
    await userEvent.click(screen.getByRole("button", { name: "sin asignar 2" }));
    expect(screen.getAllByRole("article")).toHaveLength(2);
    await userEvent.type(screen.getByPlaceholderText("Buscar por cuenta, id o cliente"), "panaderia");
    expect(screen.getByText("Ninguna cuenta coincide con estos filtros")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "limpiar filtros" }));
    expect(screen.getAllByRole("article")).toHaveLength(4);
  });

  it("si no carga, ofrece reintentar", async () => {
    mocked.getMetaStatus.mockResolvedValue(metaStatus());
    mocked.getMetaAccounts.mockRejectedValueOnce(new Error("No tienes permiso")).mockResolvedValue(metaCatalog([one], pautas));
    render(<MetaDashboard />);
    expect(await screen.findByText("No tienes permiso")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "reintentar" }));
    expect(await screen.findByRole("article", { name: "Cuenta Uno" })).toBeInTheDocument();
  });
});

describe("Meta Ads: vincular", () => {
  it("una pauta elegida deja de ofrecerse en las demás filas", async () => {
    await setup();
    expect(pending()).not.toBeInTheDocument();
    await userEvent.selectOptions(picker("Cuenta Uno"), "Cliente A");
    expect(within(picker("Cuenta Dos")).queryByRole("option", { name: "Cliente A" })).not.toBeInTheDocument();
    expect(pending()).toHaveTextContent("1 vínculo sin guardar");
    await userEvent.click(screen.getByRole("button", { name: "descartar" }));
    expect(pending()).not.toBeInTheDocument();
    expect(within(picker("Cuenta Dos")).getByRole("option", { name: "Cliente A" })).toBeInTheDocument();
  });

  it("la sugerencia se ofrece, pero no se aplica sola", async () => {
    await setup([metaAccount({ suggestions: [{ clientId: "c-B", clientName: "Cliente B", pautaId: "p-B" }] })]);
    expect(picker("Cuenta Uno")).toHaveValue("");
    await userEvent.click(screen.getByRole("button", { name: "usar Cliente B: escribió este id" }));
    expect(picker("Cuenta Uno")).toHaveValue("p-B");
  });

  it("nada se guarda sin revisar los pares; el lote lleva cuenta, cliente y pauta", async () => {
    await setup([one, metaAccount({ ...two, currency: "COP" })]);
    await userEvent.selectOptions(picker("Cuenta Uno"), "Cliente A");
    await userEvent.selectOptions(picker("Cuenta Dos"), "Cliente B · Grupo");
    await userEvent.click(screen.getByRole("button", { name: "revisar y vincular" }));
    const dialog = within(screen.getByRole("dialog", { name: "Revisa los 2 vínculos" }));
    expect(dialog.getAllByRole("listitem")).toHaveLength(2);
    expect(dialog.getByText(/Opera en COP/)).toBeInTheDocument();
    expect(mocked.bindMetaAccounts).not.toHaveBeenCalled();
    mocked.bindMetaAccounts.mockResolvedValue(batch([{ externalMetaAccountId: "act_111111" }, { externalMetaAccountId: "act_222222", outcome: "CONFLICT", message: "La pauta ya está vinculada a otra cuenta de Meta" }]));
    await userEvent.click(dialog.getByRole("button", { name: "Vincular" }));
    expect(mocked.bindMetaAccounts).toHaveBeenCalledWith([
      { externalMetaAccountId: "act_111111", clientId: "c-A", pautaId: "p-A" },
      { externalMetaAccountId: "act_222222", clientId: "c-B", pautaId: "p-B" },
    ]);
    expect(await screen.findByText("1 cuenta vinculada. 1 no se pudo vincular: el motivo está en su fila.")).toBeInTheDocument();
    expect(row("Cuenta Dos").getByText("La pauta ya está vinculada a otra cuenta de Meta")).toBeInTheDocument();
    expect(pending()).not.toBeInTheDocument();
  });

  it("si la petición falla, los pares siguen ahí para reintentar", async () => {
    await setup();
    await userEvent.selectOptions(picker("Cuenta Uno"), "Cliente A");
    await userEvent.click(screen.getByRole("button", { name: "revisar y vincular" }));
    mocked.bindMetaAccounts.mockRejectedValue(new Error("Sin conexión"));
    await userEvent.click(screen.getByRole("button", { name: "Vincular" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sin conexión");
    await userEvent.click(screen.getByRole("button", { name: "Volver" }));
    expect(picker("Cuenta Uno")).toHaveValue("p-A");
  });

  it("una elección que otra persona ya usó se descarta al recargar", async () => {
    await setup([one]);
    await userEvent.selectOptions(picker("Cuenta Uno"), "Cliente A");
    mocked.getMetaAccounts.mockResolvedValue(metaCatalog([one], [pautas[1]!]));
    mocked.discoverMetaAccounts.mockResolvedValue({ listed: 1, created: 0, updated: 1, noLongerAccessible: 0 });
    await userEvent.click(screen.getByRole("button", { name: "descubrir cuentas" }));
    await waitFor(() => expect(pending()).not.toBeInTheDocument());
    expect(picker("Cuenta Uno")).toHaveValue("");
  });
});

describe("Meta Ads: importar ids", () => {
  async function open() {
    await setup();
    await userEvent.click(screen.getByRole("button", { name: "importar ids" }));
    return within(screen.getByRole("dialog", { name: "Importar cuentas" }));
  }

  it("dice cuántas reconoce, importa y se cierra", async () => {
    const dialog = await open();
    expect(dialog.getByRole("button", { name: "Importar" })).toBeDisabled();
    await userEvent.type(dialog.getByRole("textbox"), "555555{enter}hola");
    expect(dialog.getByRole("textbox")).toHaveAccessibleDescription("1 cuenta reconocida · 1 línea sin id");
    mocked.importMetaAccounts.mockResolvedValue({ results: [{ input: "act_555555", externalAccountId: "act_555555", outcome: "IMPORTED" }] });
    await userEvent.click(dialog.getByRole("button", { name: "Importar" }));
    expect(mocked.importMetaAccounts).toHaveBeenCalledWith(["act_555555"]);
    expect(await screen.findByText("1 cuenta importada.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("las que Meta no deja leer se quedan a la vista con su motivo", async () => {
    const dialog = await open();
    await userEvent.type(dialog.getByRole("textbox"), "555555,666666");
    mocked.importMetaAccounts.mockResolvedValue({ results: [{ input: "act_555555", externalAccountId: "act_555555", outcome: "IMPORTED" }, { input: "act_666666", externalAccountId: "act_666666", outcome: "NOT_ACCESSIBLE", message: "Meta no deja leer la cuenta" }] });
    await userEvent.click(dialog.getByRole("button", { name: "Importar" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("1 cuenta no se pudo leeract_666666 Meta no deja leer la cuenta");
    expect(dialog.getByRole("textbox")).toHaveValue("act_666666");
  });

  it("más de 200 no se envían", async () => {
    const dialog = await open();
    const box = dialog.getByRole("textbox");
    await userEvent.click(box);
    await userEvent.paste(Array.from({ length: 201 }, (_, index) => `act_${100000 + index}`).join("\n"));
    expect(box).toHaveAccessibleDescription("Importa hasta 200 cuentas por vez.");
    expect(dialog.getByRole("button", { name: "Importar" })).toBeDisabled();
  });
});
