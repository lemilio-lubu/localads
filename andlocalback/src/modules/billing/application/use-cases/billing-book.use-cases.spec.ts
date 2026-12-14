import { describe, expect, it, vi } from "vitest";
import { BillingBookOwner, BillingProfile, BillingProfileData } from "../../domain/billing-profile";
import { BillingBookHolder, BillingBookRepository } from "../ports/billing-book.repository";
import { GetBillingBook } from "./get-billing-book";
import { ArchiveBillingProfile, SetDefaultBillingProfile } from "./manage-billing-default";
import { AddBillingProfile, UpdateBillingProfile } from "./save-billing-profile";

const ownData = { name: "Bogati S.A.", idType: "RUC" as const, idNumber: "1790012345001", email: "f@bogati.ec", address: null, phone: null, branch: "Bogati Norte" };
const holder: BillingBookHolder = { owner: { groupId: "g1" }, ownData };
const stored: BillingProfile = { id: "p1", ruc: "1791122334001", name: "Pérez Hermanos", email: "pagos@perez.ec", address: null, phone: null, isDefault: true };
const input = { ruc: "1791122334001", name: "Pérez Hermanos", email: "pagos@perez.ec" };

function books(overrides: Partial<BillingBookRepository> = {}) {
  return {
    holderOf: vi.fn(async (clientId: string): Promise<BillingBookHolder | null> => (clientId === "c1" ? holder : null)),
    list: vi.fn(async (_owner: BillingBookOwner) => [stored]),
    branchEmails: vi.fn(async (_owner: BillingBookOwner, clientIds: readonly string[]) => clientIds.map((id) => ({ branch: `Bogati ${id}`, email: `${id}@bogati.ec` }))),
    create: vi.fn(async (_owner: BillingBookOwner, id: string, data: BillingProfileData, makeDefault: boolean, _limit: number): Promise<BillingProfile> => ({ ...data, id, isDefault: makeDefault })),
    update: vi.fn(async (_owner: BillingBookOwner, id: string, data: BillingProfileData): Promise<BillingProfile | null> => (id === "p1" ? { ...data, id, isDefault: true } : null)),
    archive: vi.fn(async (_owner: BillingBookOwner, id: string) => id === "p1"),
    setDefault: vi.fn(async (_owner: BillingBookOwner, id: string | null) => id === null || id === "p1"),
    ...overrides,
  } satisfies BillingBookRepository;
}

describe("libreta de facturación: casos de uso", () => {
  it("muestra los datos propios, los otros y cuál es el predeterminado", async () => {
    const repository = books();
    expect(await new GetBillingBook(repository).execute({ clientId: "c1" })).toEqual({ ownData, branchEmails: [{ branch: "Bogati c1", email: "c1@bogati.ec" }], profiles: [stored], defaultProfileId: "p1" });
    expect(repository.list).toHaveBeenCalledWith({ groupId: "g1" });
  });

  it("trae el correo de cada sucursal que el cliente ve, para saber a dónde llega cada factura", async () => {
    const repository = books();
    const book = await new GetBillingBook(repository).execute({ clientId: "c1", visibleClientIds: ["c1", "c2"] });
    expect(repository.branchEmails).toHaveBeenCalledWith({ groupId: "g1" }, ["c1", "c2"]);
    expect(book.branchEmails).toEqual([{ branch: "Bogati c1", email: "c1@bogati.ec" }, { branch: "Bogati c2", email: "c2@bogati.ec" }]);
  });

  it("sin otros predeterminados, se usan los datos propios", async () => {
    const repository = books({ list: vi.fn(async () => [{ ...stored, isDefault: false }]) });
    expect((await new GetBillingBook(repository).execute({ clientId: "c1" })).defaultProfileId).toBeNull();
  });

  it("añade datos normalizados a la libreta del dueño, con el límite y la marca de predeterminado", async () => {
    const repository = books();
    const added = await new AddBillingProfile(repository, () => "p2").execute({ clientId: "c1", profile: { ...input, email: "PAGOS@perez.ec" }, makeDefault: true });
    expect(added).toMatchObject({ id: "p2", email: "pagos@perez.ec", isDefault: true });
    expect(repository.create).toHaveBeenCalledWith({ groupId: "g1" }, "p2", expect.objectContaining({ ruc: "1791122334001" }), true, 20);
  });

  it("datos inválidos no llegan al repositorio", async () => {
    const repository = books();
    await expect(new AddBillingProfile(repository, () => "p2").execute({ clientId: "c1", profile: { ...input, ruc: "123" } })).rejects.toMatchObject({ code: "INVALID_RUC" });
    expect(repository.create).not.toHaveBeenCalled();
  });

  it("edita solo datos de su libreta", async () => {
    const repository = books();
    await expect(new UpdateBillingProfile(repository).execute({ clientId: "c1", profileId: "p1", profile: input })).resolves.toMatchObject({ id: "p1" });
    await expect(new UpdateBillingProfile(repository).execute({ clientId: "c1", profileId: "ajeno", profile: input })).rejects.toMatchObject({ code: "BILLING_PROFILE_NOT_FOUND", status: 404 });
  });

  it("archiva y elige el predeterminado solo con datos de su libreta; null vuelve a los datos propios", async () => {
    const repository = books();
    await new ArchiveBillingProfile(repository).execute({ clientId: "c1", profileId: "p1" });
    await expect(new ArchiveBillingProfile(repository).execute({ clientId: "c1", profileId: "ajeno" })).rejects.toMatchObject({ code: "BILLING_PROFILE_NOT_FOUND" });
    await new SetDefaultBillingProfile(repository).execute({ clientId: "c1", profileId: null });
    expect(repository.setDefault).toHaveBeenLastCalledWith({ groupId: "g1" }, null);
    await expect(new SetDefaultBillingProfile(repository).execute({ clientId: "c1", profileId: "ajeno" })).rejects.toMatchObject({ code: "BILLING_PROFILE_NOT_FOUND" });
  });

  it("un cliente que no existe no tiene libreta", async () => {
    await expect(new GetBillingBook(books()).execute({ clientId: "nadie" })).rejects.toMatchObject({ code: "CLIENT_NOT_FOUND", status: 404 });
  });
});
